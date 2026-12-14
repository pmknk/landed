import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
    LOCAL_WORKER_NAME_PATTERN,
    type LocalWorker,
    type LocalWorkerJob,
    type LocalWorkerSettings,
    type LocalWorkerState,
} from '@landed/contracts';
import { recordWorker } from './leftovers.js';
import { LogFile, log } from './log.js';
import { stopChild } from './processes.js';
import { workersDir } from './paths.js';
import { sampleUsage, type Usage } from './usage.js';
import { childEnv, cliMain, nodeBinary } from './runtime.js';
import {
    SecretKey,
    deleteSecret,
    secret,
    setSecret,
    settings,
    updateSettings,
    type StoredWorker,
} from './store.js';
import type { LocalApi } from './local-api.js';

// The workers Landed Desktop runs on this computer: one `landed worker` process each, on the
// bundled Node, with its token in the environment (never on the command line), its own
// LANDED_HOME (<data folder>/workers/<name>) and its own log file. A worker that exits without
// being asked to is started again after 2, 4, 8 … up to 60 seconds. The worker tells the app
// which job it is on over an IPC channel (apps/cli/src/worker/desktop-status.ts), and stops
// when the app asks over the same channel, or when the app goes away.

const FIRST_BACKOFF_S = 2;
const LONGEST_BACKOFF_S = 60;
/** A worker that exits sooner than this after its start "stopped right after start". */
const EARLY_EXIT_MS = 10_000;
/** How long an idle worker gets to exit after it was asked to stop, before its tree is killed. */
const STOP_GRACE_MS = 3_000;
/** A worker on a job gets longer: it stops the job and reports it as failed first. */
const STOP_BUSY_GRACE_MS = 6_000;

interface Running {
    readonly child: ChildProcess;
    readonly startedAt: Date;
    stopRequested: LocalWorker['stoppedBy'];
}

interface WorkerRuntime {
    state: LocalWorkerState;
    running: Running | null;
    stoppedAt: Date | null;
    stoppedBy: LocalWorker['stoppedBy'];
    lastError: string | null;
    restarts: number;
    backoff: number;
    retryTimer: NodeJS.Timeout | null;
    job: LocalWorkerJob | null;
    lastJobAt: Date | null;
    usage: Usage | null;
    lastLines: string[];
    readonly log: LogFile;
}

export class LocalWorkerError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'LocalWorkerError';
    }
}

/** `worker-4` → `worker-5`; `build` → `build-2`. */
function nextName(name: string): string {
    const match = /^(.*?)-?(\d+)$/.exec(name);
    if (match && match[2] !== undefined) {
        const base = match[1] ?? '';
        return `${base}${base === '' ? '' : '-'}${Number(match[2]) + 1}`;
    }
    return `${name}-2`;
}

export class WorkerManager extends EventEmitter<{ changed: [] }> {
    private readonly runtimes = new Map<string, WorkerRuntime>();
    private apiBase = '';
    private api: LocalApi | null = null;
    private sampler: NodeJS.Timeout | null = null;
    private quitting = false;

    /** Where workers connect, and the API client that makes and removes their tokens. */
    connect(apiBase: string, api: LocalApi): void {
        this.apiBase = apiBase;
        this.api = api;
        this.sampler ??= setInterval(() => void this.sample(), 3_000);
    }

    private stored(): readonly StoredWorker[] {
        return settings().workers;
    }

    private storedOf(name: string): StoredWorker {
        const found = this.stored().find((worker) => worker.name === name);
        if (found === undefined) throw new LocalWorkerError(`There is no local worker ${name}.`);
        return found;
    }

    private runtimeOf(name: string): WorkerRuntime {
        let runtime = this.runtimes.get(name);
        if (runtime === undefined) {
            runtime = {
                state: 'stopped',
                running: null,
                stoppedAt: null,
                stoppedBy: null,
                lastError: null,
                restarts: 0,
                backoff: FIRST_BACKOFF_S,
                retryTimer: null,
                job: null,
                lastJobAt: null,
                usage: null,
                lastLines: [],
                log: new LogFile(`worker-${name}`),
            };
            this.runtimes.set(name, runtime);
        }
        return runtime;
    }

    private changed(): void {
        this.emit('changed');
    }

    list(): LocalWorker[] {
        return this.stored().map((worker) => {
            const runtime = this.runtimeOf(worker.name);
            return {
                name: worker.name,
                workerId: worker.workerId,
                state: runtime.state,
                pid: runtime.running?.child.pid ?? null,
                startedAt: runtime.running?.startedAt.toISOString() ?? null,
                stoppedAt: runtime.stoppedAt?.toISOString() ?? null,
                stoppedBy: runtime.stoppedBy,
                lastError: runtime.lastError,
                restarts: runtime.restarts,
                job: runtime.job,
                lastJobAt: runtime.lastJobAt?.toISOString() ?? null,
                cpu: runtime.running ? (runtime.usage?.cpu ?? null) : null,
                memoryMb: runtime.running ? (runtime.usage?.memoryMb ?? null) : null,
                runFolder: this.runFolderOf(worker.name),
                logFile: runtime.log.path,
                settings: worker.settings,
            };
        });
    }

    runFolderOf(name: string): string {
        return join(workersDir(), name);
    }

    /** The next free name after the highest numbered one, e.g. `worker-4`. */
    suggestName(): string {
        const names = new Set(this.stored().map(({ name }) => name));
        let candidate = 'worker-1';
        while (names.has(candidate)) candidate = nextName(candidate);
        return candidate;
    }

    /** `count` names from `name` on, skipping names in use; throws when `name` itself is used. */
    namesFor(name: string, count: number): string[] {
        const used = new Set(this.stored().map((worker) => worker.name));
        if (used.has(name)) {
            throw new LocalWorkerError(
                `${name} already exists on this computer. Try ${this.suggestName()}.`,
            );
        }
        const names = [name];
        let candidate = name;
        while (names.length < count) {
            candidate = nextName(candidate);
            if (!used.has(candidate)) names.push(candidate);
        }
        return names;
    }

    /** Makes workers in the workspace, keeps their tokens, and starts them. */
    async add(
        workspaceId: string,
        name: string,
        count: number,
        workerSettings: LocalWorkerSettings,
    ): Promise<string[]> {
        if (this.api === null) throw new LocalWorkerError('Landed is not running yet.');
        if (!LOCAL_WORKER_NAME_PATTERN.test(name)) {
            throw new LocalWorkerError('Use lowercase letters, numbers and dashes.');
        }
        const names = this.namesFor(name, count);
        for (const workerName of names) {
            const issued = await this.api.createWorker(workspaceId, workerName);
            await setSecret(SecretKey.worker(workerName), issued.token);
            updateSettings((current) => ({
                ...current,
                workers: [
                    ...current.workers,
                    {
                        name: workerName,
                        workerId: issued.worker.id,
                        settings: workerSettings,
                        createdAt: new Date().toISOString(),
                        stoppedByYou: false,
                    },
                ],
            }));
            log(`Added local worker ${workerName}.`);
            this.start(workerName);
        }
        return names;
    }

    /** Stops it, removes it from the workspace and forgets its token; its run folder stays. */
    async remove(workspaceId: string, name: string): Promise<void> {
        const worker = this.storedOf(name);
        await this.stop(name, 'you');
        if (this.api !== null) {
            await this.api.deleteWorker(workspaceId, worker.workerId).catch((error: unknown) => {
                log(`Could not remove ${name} from the workspace: ${String(error)}`);
            });
        }
        await deleteSecret(SecretKey.worker(name));
        updateSettings((current) => ({
            ...current,
            workers: current.workers.filter((w) => w.name !== name),
        }));
        this.runtimes.get(name)?.log.close();
        this.runtimes.delete(name);
        log(`Removed local worker ${name}.`);
        this.changed();
    }

    /** Changes its settings; a running worker restarts with them. */
    async update(name: string, workerSettings: LocalWorkerSettings): Promise<void> {
        this.storedOf(name);
        updateSettings((current) => ({
            ...current,
            workers: current.workers.map((worker) =>
                worker.name === name ? { ...worker, settings: workerSettings } : worker,
            ),
        }));
        const runtime = this.runtimeOf(name);
        if (runtime.running !== null) await this.restart(name);
        else this.changed();
    }

    /** Starts every worker that starts with Landed and was not stopped by the person. */
    startAll(): void {
        for (const worker of this.stored()) {
            if (worker.settings.startWithLanded && !worker.stoppedByYou) this.start(worker.name);
        }
    }

    start(name: string): void {
        const worker = this.storedOf(name);
        const runtime = this.runtimeOf(name);
        if (runtime.retryTimer !== null) clearTimeout(runtime.retryTimer);
        runtime.retryTimer = null;
        if (runtime.running !== null || this.quitting) return;
        const token = secret(SecretKey.worker(name));
        if (token === null) {
            runtime.state = 'crashed';
            runtime.lastError =
                'Its token is missing on this computer. Remove it and add it again.';
            this.changed();
            return;
        }
        if (worker.stoppedByYou) {
            updateSettings((current) => ({
                ...current,
                workers: current.workers.map((w) =>
                    w.name === name ? { ...w, stoppedByYou: false } : w,
                ),
            }));
        }
        const home = this.runFolderOf(name);
        mkdirSync(home, { recursive: true });
        const args = [cliMain(), 'worker', '--host', this.apiBase];
        if (worker.settings.allowTerminal) args.push('--allow-terminal');
        for (const dir of worker.settings.pagesDirs) args.push('--pages-dir', dir);
        runtime.log.write(
            'app',
            `starting ${name}: landed worker --host ${this.apiBase}${worker.settings.allowTerminal ? ' --allow-terminal' : ''}${worker.settings.pagesDirs.map((dir) => ` --pages-dir ${dir}`).join('')}`,
        );
        const child = spawn(nodeBinary(), args, {
            cwd: home,
            env: childEnv({ LANDED_TOKEN: token, LANDED_HOME: home }),
            stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
            windowsHide: true,
        });
        if (child.pid !== undefined) recordWorker(name, child.pid);
        const running: Running = { child, startedAt: new Date(), stopRequested: null };
        runtime.running = running;
        runtime.state = 'starting';
        runtime.job = null;
        runtime.lastLines = [];
        const onOutput = (tag: string) => (chunk: string) => {
            runtime.log.writeChunk(tag, chunk);
            const lines = chunk.split(/\r?\n/).filter((line) => line.trim() !== '');
            runtime.lastLines.push(...lines);
            if (runtime.lastLines.length > 20)
                runtime.lastLines.splice(0, runtime.lastLines.length - 20);
            if (
                runtime.state === 'starting' &&
                lines.some((line) => line.startsWith('✓ Connected'))
            ) {
                runtime.state = 'running';
                runtime.backoff = FIRST_BACKOFF_S;
                runtime.lastError = null;
                this.changed();
            }
        };
        child.stdout?.setEncoding('utf8').on('data', onOutput('out'));
        child.stderr?.setEncoding('utf8').on('data', onOutput('err'));
        child.on('message', (message: unknown) => this.onStatus(runtime, message));
        child.on('error', (error) => runtime.log.write('app', `could not start: ${error.message}`));
        child.on('exit', (code, signal) => this.onExit(name, runtime, running, code, signal));
        this.changed();
    }

    private onStatus(runtime: WorkerRuntime, message: unknown): void {
        if (typeof message !== 'object' || message === null) return;
        const status = message as {
            type?: unknown;
            state?: unknown;
            job?: Record<string, unknown>;
        };
        if (status.type !== 'landed-worker-status') return;
        if (status.state === 'busy' && status.job) {
            const text = (value: unknown) => (typeof value === 'string' ? value.slice(0, 200) : '');
            runtime.job = {
                id: text(status.job['id']),
                kind: text(status.job['kind']),
                key: text(status.job['key']),
                title: text(status.job['title']),
                startedAt: new Date().toISOString(),
            };
        } else if (status.state === 'idle') {
            if (runtime.job !== null) runtime.lastJobAt = new Date();
            runtime.job = null;
        }
        this.changed();
    }

    private onExit(
        name: string,
        runtime: WorkerRuntime,
        running: Running,
        code: number | null,
        signal: NodeJS.Signals | null,
    ): void {
        runtime.log.write('app', `exited (code ${code ?? 'null'}${signal ? `, ${signal}` : ''})`);
        if (runtime.running !== running) return;
        recordWorker(name, null);
        runtime.running = null;
        runtime.job = null;
        runtime.usage = null;
        runtime.stoppedAt = new Date();
        if (running.stopRequested !== null) {
            runtime.stoppedBy = running.stopRequested;
            runtime.state = running.stopRequested === 'pause' ? 'paused' : 'stopped';
            this.changed();
            return;
        }
        // Not asked to stop: a crash. Say why when it stopped right away, and start it again.
        runtime.stoppedBy = 'crash';
        runtime.state = 'crashed';
        const early = Date.now() - running.startedAt.getTime() < EARLY_EXIT_MS;
        const reason = runtime.lastLines
            .filter((line) => line.startsWith('✗') || /error/i.test(line))
            .at(-1);
        runtime.lastError = early
            ? (reason?.replace(/^✗\s*/, '') ?? `It exited with code ${code ?? 'null'}.`)
            : null;
        const delay = runtime.backoff;
        runtime.backoff = Math.min(runtime.backoff * 2, LONGEST_BACKOFF_S);
        runtime.restarts += 1;
        log(`Local worker ${name} stopped unexpectedly; starting it again in ${delay} s.`);
        if (!this.quitting) {
            runtime.retryTimer = setTimeout(() => {
                runtime.retryTimer = null;
                if (this.stored().some((worker) => worker.name === name)) this.start(name);
            }, delay * 1000);
        }
        this.changed();
    }

    /** Stops it: asks it over the channel (its job is stopped and reported), then kills it. */
    async stop(name: string, by: Exclude<LocalWorker['stoppedBy'], null | 'crash'>): Promise<void> {
        const runtime = this.runtimeOf(name);
        if (runtime.retryTimer !== null) {
            clearTimeout(runtime.retryTimer);
            runtime.retryTimer = null;
            runtime.state = by === 'pause' ? 'paused' : 'stopped';
            runtime.stoppedBy = by;
        }
        if (by === 'you') {
            updateSettings((current) => ({
                ...current,
                workers: current.workers.map((w) =>
                    w.name === name ? { ...w, stoppedByYou: true } : w,
                ),
            }));
        }
        const running = runtime.running;
        if (running === null) {
            this.changed();
            return;
        }
        running.stopRequested = by;
        runtime.state = 'stopping';
        this.changed();
        const { child } = running;
        const busy = runtime.job !== null;
        const outcome = await stopChild(
            child,
            () => {
                // Asked over the channel it stops at once: its scans, requests and job.
                if (child.connected) {
                    child.send({ type: 'landed-worker-stop' });
                    return true;
                }
                // No channel: SIGTERM, which it handles the same way; Windows has none.
                return process.platform !== 'win32' && child.kill('SIGTERM');
            },
            busy ? STOP_BUSY_GRACE_MS : STOP_GRACE_MS,
        );
        const message = `stopped in ${outcome.ms} ms (${outcome.how === 'killed' ? 'did not exit in time: its processes were killed' : outcome.how === 'asked' ? 'exited when asked' : 'had exited'}${busy ? ', was on a job' : ''}${outcome.leftovers > 0 ? `, ${outcome.leftovers} leftover processes killed` : ''})`;
        runtime.log.write('app', message);
        log(`Local worker ${name} ${message}.`);
    }

    async restart(name: string): Promise<void> {
        await this.stop(name, 'quit');
        this.start(name);
    }

    /** Stops every running worker until `resumeAll`. */
    async pauseAll(): Promise<void> {
        await Promise.all(
            this.stored()
                .filter((worker) => {
                    const runtime = this.runtimeOf(worker.name);
                    return runtime.running !== null || runtime.retryTimer !== null;
                })
                .map((worker) => this.stop(worker.name, 'pause')),
        );
    }

    resumeAll(): void {
        for (const worker of this.stored()) {
            if (this.runtimeOf(worker.name).state === 'paused') this.start(worker.name);
        }
    }

    /** Whether any worker is paused (the tray offers "Resume" then). */
    get paused(): boolean {
        return this.stored().some((worker) => this.runtimeOf(worker.name).state === 'paused');
    }

    /** The jobs running now, with their workers. */
    runningJobs(): { readonly worker: string; readonly job: LocalWorkerJob }[] {
        return this.stored().flatMap((worker) => {
            const job = this.runtimeOf(worker.name).job;
            return job === null ? [] : [{ worker: worker.name, job }];
        });
    }

    /** Stops every worker for good (the app quits). */
    async stopAll(): Promise<void> {
        this.quitting = true;
        if (this.sampler !== null) clearInterval(this.sampler);
        await Promise.all(this.stored().map((worker) => this.stop(worker.name, 'quit')));
    }

    /** The last lines of a worker's log. */
    logTail(name: string, count = 400): string[] {
        this.storedOf(name);
        return this.runtimeOf(name).log.tail(count);
    }

    logPath(name: string): string {
        this.storedOf(name);
        return this.runtimeOf(name).log.path;
    }

    private async sample(): Promise<void> {
        const pids = [...this.runtimes.values()]
            .map((runtime) => runtime.running?.child.pid)
            .filter((pid): pid is number => pid !== undefined);
        if (pids.length === 0) return;
        const usage = await sampleUsage(pids);
        let changed = false;
        for (const runtime of this.runtimes.values()) {
            const pid = runtime.running?.child.pid;
            if (pid === undefined) continue;
            const next = usage.get(pid) ?? null;
            if (next?.cpu !== runtime.usage?.cpu || next?.memoryMb !== runtime.usage?.memoryMb)
                changed = true;
            runtime.usage = next;
        }
        if (changed) this.changed();
    }
}

export const workers = new WorkerManager();
