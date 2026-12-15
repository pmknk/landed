import { homedir, hostname } from 'node:os';
import {
    JOB_POLL_SECONDS,
    LIGHT_JOB_KINDS,
    LONG_POLL_SECONDS,
    type WorkerAbilities,
    type WorkerHost,
    type WorkerJob,
} from '@landed/contracts';
import { claudeAuthMode } from '../jobs/claude-auth';
import { ghReady } from '../jobs/github';
import { runJob } from '../jobs/run-job';
import { PageSync, pagesDirsOf } from '../pages/page-sync';
import { WorkerMcpSync } from '../mcp/worker-mcp-sync';
import { MachineTestsSync } from '../jobs/tests/machine-tests';
import { setWorkerName } from '../shared/worker-identity';
import { SecretStore } from '../secrets/secret-store';
import { SecretMask } from '../shared/secret-mask';
import { TerminalChannel } from '../terminal/terminal-channel';
import { WorkerApiClient, WorkerApiError, WorkerApiFailure } from './api-client';
import { closeDesktopChannel, reportBusy, reportIdle, stopWithDesktop } from './desktop-status';
import { killAllChildren } from '../shared/child-process';
import { parseWorkerArguments, WORKER_USAGE, type WorkerConfig } from './worker-arguments';

// `landed worker`: connects this machine to a workspace with its token, says hello, then
// sends a heartbeat and runs the workspace's jobs, one at a time, until Ctrl+C or SIGTERM
// (exit 0; a job in progress is stopped and reported as failed). A refused token exits 1;
// while Landed cannot be reached it retries, waiting 2, 4, 8 … up to 30 seconds, and says
// hello again once it is back. The token and secret values are never printed. The hello and
// each heartbeat tell Landed what this worker has: the NAMES of its secrets (read afresh each
// time, so `landed secret set` and `unset` show up at the next heartbeat) and whether `gh` is
// signed in; Landed gives it the jobs that need them. With `--allow-terminal` they also say
// that terminals are on, and a terminal channel (src/terminal) connects after the first hello.

/** The CLI's name and version, as `main.ts` knows them. */
export interface Tool {
    readonly name: string;
    readonly version: string;
}

const FIRST_RETRY_SECONDS = 2;
const LONGEST_RETRY_SECONDS = 30;

/** Aborted on Ctrl+C or SIGTERM: ends a wait or a request in flight at once. */
const stop = new AbortController();

function onSignal(signal: NodeJS.Signals): void {
    if (stop.signal.aborted) return;
    console.log(`Received ${signal}, stopping…`);
    stop.abort();
}

/** Waits `seconds`, or less when the worker is stopped meanwhile. */
function sleep(seconds: number): Promise<void> {
    if (stop.signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
        const done = () => {
            clearTimeout(timer);
            stop.signal.removeEventListener('abort', done);
            resolve();
        };
        const timer = setTimeout(done, seconds * 1000);
        stop.signal.addEventListener('abort', done, { once: true });
    });
}

/** How long whether `gh` is signed in is trusted before it is checked again. */
const GH_CHECK_MS = 5 * 60_000;
let ghChecked: { at: number; ready: boolean } | null = null;

/** Whether this worker was started with `--allow-terminal`; set once by `run`. */
let terminalAllowed = false;

/**
 * What this worker has for jobs: its secrets' names (never their values), `gh`, and how its
 * `claude` signs in (found once).
 */
async function abilities(): Promise<WorkerAbilities> {
    const secretNames = await new SecretStore().names().catch(() => []);
    if (ghChecked === null || Date.now() - ghChecked.at > GH_CHECK_MS) {
        const ready = await ghReady(homedir(), stop.signal).catch(() => false);
        ghChecked = { at: Date.now(), ready };
    }
    return {
        secretNames,
        githubCli: ghChecked.ready,
        terminal: terminalAllowed,
        claudeAuth: await claudeAuthMode(stop.signal),
    };
}

const warned = new Set<string>();
/** Prints a warning the first time this process meets it, not before every job. */
function warnOnce(message: string): void {
    if (warned.has(message)) return;
    if (warned.size >= 100) warned.clear();
    warned.add(message);
    console.error(message);
}

/** Sends a heartbeat every `seconds` until the worker is stopped; throws when one fails. */
async function beat(api: WorkerApiClient, seconds: number): Promise<void> {
    for (;;) {
        await sleep(seconds);
        if (stop.signal.aborted) return;
        await api.heartbeat(await abilities(), stop.signal);
    }
}

/** How many light jobs (LIGHT_JOB_KINDS: reading skills, listing tools…) run at once. */
const LIGHT_AT_ONCE = 4;

/** Resolves when the worker is stopped. */
const stopped = new Promise<void>((resolve) =>
    stop.signal.addEventListener('abort', () => resolve(), { once: true }),
);

/**
 * Claims jobs and runs them until the worker is stopped or a claim fails. Landed holds each
 * claim open (`LONG_POLL_SECONDS`) and answers as soon as a job is queued for this worker, so
 * an idle worker starts a new job at once; an older Landed answers at once, and the worker
 * then asks again every `JOB_POLL_SECONDS`. One job at a time, as ever — except light jobs
 * (`LIGHT_JOB_KINDS`: short reads, never in a ticket's folder), which run beside it, up to
 * `LIGHT_AT_ONCE` together: while a job runs, a second lane claims only light jobs. Only the one
 * job is reported to Landed Desktop (busy/idle). The secrets are read afresh for each job, so
 * `landed secret set` needs no restart.
 */
async function work(api: WorkerApiClient, token: string): Promise<void> {
    /** Whether Landed holds claims open (it says so on each answer). */
    let held = true;
    const lights = new Set<Promise<void>>();
    /** Set while the one (not light) job runs; the light lane waits for it. */
    let busy: { readonly done: Promise<void> } | null = null;
    let busyStarted: () => void = () => undefined;
    let busyStart = new Promise<void>((resolve) => (busyStarted = resolve));

    const runOne = async (job: WorkerJob): Promise<void> => {
        const secrets = await new SecretStore().all().catch((error: unknown) => {
            warnOnce(`! ${error instanceof Error ? error.message : String(error)}`);
            return {};
        });
        const mask = new SecretMask([...Object.values(secrets), token]);
        await runJob(job, { api, workerStop: stop.signal, secrets, mask });
    };
    const runLight = (job: WorkerJob): void => {
        const running = runOne(job)
            .catch((error: unknown) => {
                if (!stop.signal.aborted) console.error(`✗ ${messageOf(error)}`);
            })
            .finally(() => lights.delete(running));
        lights.add(running);
    };
    /** Waits until a light slot is free (or the worker stops). */
    const lightSlot = async (): Promise<void> => {
        while (lights.size >= LIGHT_AT_ONCE && !stop.signal.aborted) {
            await Promise.race([...lights, stopped]);
        }
    };

    /** Claims with retries while Landed cannot be reached; null when the worker stopped. */
    const claim = async (
        lightOnly: boolean,
    ): Promise<{ job: WorkerJob | null; held: boolean } | null> => {
        let retrySeconds = FIRST_RETRY_SECONDS;
        while (!stop.signal.aborted) {
            try {
                return await api.claimJobHeld(stop.signal, {
                    waitSeconds: held ? LONG_POLL_SECONDS : 0,
                    lightOnly,
                });
            } catch (error) {
                if (stop.signal.aborted) return null;
                const unavailable =
                    error instanceof WorkerApiError &&
                    error.failure === WorkerApiFailure.Unavailable;
                if (!unavailable) throw error;
                // The heartbeat says Landed cannot be reached; ask again later.
                await sleep(retrySeconds);
                retrySeconds = Math.min(retrySeconds * 2, LONGEST_RETRY_SECONDS);
            }
        }
        return null;
    };

    /** The light lane: while the one job runs, claims light jobs only. */
    const lightLane = async (): Promise<void> => {
        while (!stop.signal.aborted) {
            if (busy === null) {
                await Promise.race([busyStart, stopped]);
                continue;
            }
            if (!held) {
                // An older Landed cannot hand out light jobs only: wait for the job.
                await Promise.race([busy.done, stopped]);
                continue;
            }
            await lightSlot();
            const answer = await claim(true);
            if (answer === null) return;
            held = answer.held;
            if (answer.job !== null) runLight(answer.job);
        }
    };
    const lane = lightLane();

    try {
        while (!stop.signal.aborted) {
            const answer = await claim(false);
            if (answer === null) break;
            held = answer.held;
            const job = answer.job;
            if (job === null) {
                if (!held) await sleep(JOB_POLL_SECONDS);
                continue;
            }
            if (held && (LIGHT_JOB_KINDS.includes(job.kind) || job.chat?.conductor != null)) {
                runLight(job);
                await lightSlot();
                continue;
            }
            reportBusy(job);
            const done = runOne(job);
            busy = { done };
            busyStarted();
            try {
                await done;
            } finally {
                busy = null;
                busyStart = new Promise<void>((resolve) => (busyStarted = resolve));
                reportIdle();
            }
        }
    } finally {
        // Stopped (or a claim was refused): the light jobs stop with the worker.
        await Promise.allSettled([lane, ...lights]);
    }
}

const messageOf = (error: unknown): string =>
    error instanceof Error ? error.message : String(error);

/** Runs the worker until it is stopped or its token is refused; resolves with the exit code. */
async function run(config: WorkerConfig, tool: Tool): Promise<number> {
    const host: WorkerHost = {
        hostname: hostname().slice(0, 255) || 'unknown',
        os: `${process.platform} ${process.arch}`,
        version: tool.version,
    };
    const userAgent = `${tool.name}/${tool.version}`;
    const api = new WorkerApiClient(config.api, config.token, userAgent);
    console.log(`Landed worker ${host.version} on ${host.hostname}, connecting to ${config.api}…`);
    terminalAllowed = config.allowTerminal;
    /** The terminal channel, started after the first hello when terminals are allowed. */
    let terminals: TerminalChannel | undefined;
    const pagesDirs = pagesDirsOf(config.pagesDirs);
    let pageSync: PageSync | undefined;
    let mcpSync: WorkerMcpSync | undefined;
    let testsSync: MachineTestsSync | undefined;
    for (const dir of pagesDirs) console.log(`Pages from ${dir.shown} (--pages-dir)`);
    if (config.allowTerminal) {
        console.log('Terminals are on (--allow-terminal): its owner and Admins can open one here.');
    }

    let retrySeconds = FIRST_RETRY_SECONDS;
    /** The job loop, started after the first hello; it runs until the worker stops. */
    let jobs: Promise<void> | undefined;
    let exitCode = 0;
    while (!stop.signal.aborted) {
        try {
            const answer = await api.hello({ host, ...(await abilities()) }, stop.signal);
            console.log(`✓ Connected to ${answer.workspaceName} as "${answer.workerName}"`);
            setWorkerName(answer.workerName);
            retrySeconds = FIRST_RETRY_SECONDS;
            if (config.allowTerminal && terminals === undefined) {
                terminals = new TerminalChannel({
                    api: config.api,
                    token: config.token,
                    userAgent,
                    stop: stop.signal,
                });
                terminals.start();
            }
            if (pageSync === undefined) {
                // Also reads the repositories' `.landed/pages/` without any --pages-dir.
                pageSync = new PageSync(api, pagesDirs, stop.signal);
                pageSync.start();
            }
            if (mcpSync === undefined) {
                // This machine's Claude Code MCP servers: names only go to Landed.
                mcpSync = new WorkerMcpSync(api, stop.signal);
                mcpSync.start();
            }
            if (testsSync === undefined) {
                // This machine's tests in ~/.landed/tests: shown read only, run only here.
                testsSync = new MachineTestsSync(api, stop.signal);
                testsSync.start();
            }
            jobs ??= work(api, config.token).catch((error: unknown) => {
                if (stop.signal.aborted) return;
                console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
                exitCode = 1;
                stop.abort();
            });
            await beat(api, answer.heartbeatSeconds);
        } catch (error) {
            if (stop.signal.aborted) break;
            if (!(error instanceof WorkerApiError)) throw error;
            if (error.failure !== WorkerApiFailure.Unavailable) {
                console.error(`✗ ${error.message}`);
                stop.abort();
                await jobs;
                return 1;
            }
            console.error(`${error.message}; retrying in ${retrySeconds} s`);
            await sleep(retrySeconds);
            retrySeconds = Math.min(retrySeconds * 2, LONGEST_RETRY_SECONDS);
        }
    }
    await jobs;
    console.log('Landed worker stopped.');
    return exitCode;
}

/**
 * Runs `landed worker …` (argv without the `worker` word); resolves with the exit code:
 * 0 when stopped, 1 when the token is refused, 2 for a usage error.
 */
export async function runWorker(
    argv: readonly string[],
    env: Readonly<Record<string, string | undefined>>,
    tool: Tool,
): Promise<number> {
    const command = parseWorkerArguments(argv, env);
    if (command.kind === 'help') {
        process.stdout.write(WORKER_USAGE);
        return 0;
    }
    if (command.kind === 'usage-error') {
        console.error(`✗ ${command.message}`);
        console.error(`Run \`${tool.name} worker --help\` for the options.`);
        return 2;
    }
    process.once('SIGINT', onSignal);
    process.once('SIGTERM', onSignal);
    stopWithDesktop(() => onSignal('SIGTERM'));
    let code = 1;
    try {
        code = await run(command.config, tool);
        return code;
    } finally {
        // Nothing it started outlives it: claude, `claude mcp list`, MCP servers it checked.
        await killAllChildren();
        closeDesktopChannel();
        // Whatever still holds the event loop (a socket, a pipe of a child that will not die)
        // must not keep a stopped worker alive: it exits within EXIT_AFTER_STOP_MS.
        setTimeout(() => process.exit(code), EXIT_AFTER_STOP_MS).unref();
    }
}

/** How long a stopped worker may take to exit by itself before it exits anyway. */
const EXIT_AFTER_STOP_MS = 1_000;
