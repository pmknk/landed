import { execFile, type ChildProcess } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';

// Small helpers around child processes and ports.

export interface RunResult {
    readonly code: number | null;
    readonly stdout: string;
    readonly stderr: string;
    /** Set when the program could not be started at all (e.g. not installed). */
    readonly startError: string | null;
}

/** Runs `file args` to its end (or `timeoutMs`) and collects its output. Never throws. */
export function run(
    file: string,
    args: readonly string[],
    options: {
        readonly env?: NodeJS.ProcessEnv;
        readonly timeoutMs?: number;
        readonly cwd?: string;
    } = {},
): Promise<RunResult> {
    return new Promise((done) => {
        execFile(
            file,
            [...args],
            {
                env: options.env,
                cwd: options.cwd,
                timeout: options.timeoutMs ?? 15_000,
                windowsHide: true,
                maxBuffer: 4 * 1024 * 1024,
                encoding: 'utf8',
                // .cmd and .bat files run through the shell on Windows.
                shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(file),
            },
            (error, stdout, stderr) => {
                const startError =
                    error !== null && typeof (error as NodeJS.ErrnoException).code === 'string'
                        ? ((error as NodeJS.ErrnoException).code ?? null)
                        : null;
                done({
                    code: error === null ? 0 : typeof error.code === 'number' ? error.code : null,
                    stdout: String(stdout ?? ''),
                    stderr: String(stderr ?? ''),
                    startError,
                });
            },
        );
    });
}

/** Whether nothing listens on `port` at `host`. */
export function portIsFree(port: number, host = '127.0.0.1'): Promise<boolean> {
    return new Promise((done) => {
        const server = createServer();
        server.once('error', () => done(false));
        server.listen({ port, host, exclusive: true }, () => server.close(() => done(true)));
    });
}

/** The first free port from `start` (up to 20 tried), or null. */
export async function nextFreePort(start: number): Promise<number | null> {
    for (let port = start; port < start + 20 && port <= 65535; port++) {
        if (await portIsFree(port)) return port;
    }
    return null;
}

/** Which program listens on `port`, e.g. "postgres, PID 4120"; null when unknown. */
export async function whoListensOn(port: number): Promise<string | null> {
    if (process.platform === 'win32') {
        const netstat = await run('netstat', ['-ano', '-p', 'TCP'], { timeoutMs: 4_000 });
        const line = netstat.stdout
            .split(/\r?\n/)
            .find((row) => row.includes(`:${port} `) && /LISTENING/i.test(row));
        const pid = line?.trim().split(/\s+/).at(-1);
        if (!pid) return null;
        const tasks = await run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
            timeoutMs: 4_000,
        });
        const name = tasks.stdout.split(',')[0]?.replace(/"/g, '').trim();
        return name ? `${name}, PID ${pid}` : `PID ${pid}`;
    }
    const lsof = await run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fpc'], {
        timeoutMs: 4_000,
    });
    const pid = /^p(\d+)/m.exec(lsof.stdout)?.[1];
    const command = /^c(.+)$/m.exec(lsof.stdout)?.[1];
    if (!pid) return null;
    return command ? `${command}, PID ${pid}` : `PID ${pid}`;
}

/** Whether a process with `pid` runs. */
export function isRunning(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'EPERM';
    }
}

/** Waits until `child` exited, at most `ms`; resolves whether it did. */
export function waitForExit(child: ChildProcess, ms: number): Promise<boolean> {
    return new Promise((done) => {
        if (child.exitCode !== null || child.signalCode !== null) {
            done(true);
            return;
        }
        const timer = setTimeout(() => {
            child.off('exit', onExit);
            done(false);
        }, ms);
        const onExit = () => {
            clearTimeout(timer);
            done(true);
        };
        child.once('exit', onExit);
    });
}

/** Waits until `pid` is gone, at most `ms`; resolves whether it is. */
export async function waitForPidGone(pid: number, ms: number): Promise<boolean> {
    const until = Date.now() + ms;
    while (isRunning(pid)) {
        if (Date.now() >= until) return false;
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return true;
}

/** The ids of every process under `pid` (children, theirs…); none on Windows or when unknown. */
export async function descendantsOf(pid: number): Promise<number[]> {
    if (process.platform === 'win32') return [];
    const ps = await run('ps', ['-A', '-o', 'pid=,ppid='], { timeoutMs: 3_000 });
    const children = new Map<number, number[]>();
    for (const line of ps.stdout.split('\n')) {
        const [child, parent] = line.trim().split(/\s+/).map(Number);
        if (child === undefined || parent === undefined || !Number.isFinite(parent)) continue;
        children.set(parent, [...(children.get(parent) ?? []), child]);
    }
    const out: number[] = [];
    const queue = [pid];
    while (queue.length > 0 && out.length < 2_000) {
        for (const child of children.get(queue.shift() as number) ?? []) {
            out.push(child);
            queue.push(child);
        }
    }
    return out;
}

/**
 * Kills `pid` and everything under it at once: `taskkill /pid N /T /F` on Windows (awaited),
 * SIGKILL to the process and its descendants elsewhere. Never throws.
 */
export async function killTree(pid: number): Promise<void> {
    if (process.platform === 'win32') {
        await run('taskkill', ['/pid', String(pid), '/T', '/F'], { timeoutMs: 8_000 });
        return;
    }
    const tree = [pid, ...(await descendantsOf(pid))];
    for (const one of tree) {
        try {
            process.kill(one, 'SIGKILL');
        } catch {
            // Gone already.
        }
    }
}

/** Kills each pid of `pids` that still runs (the leftovers of a tree whose root exited). */
export function killStill(pids: readonly number[]): number {
    let killed = 0;
    for (const pid of pids) {
        if (!isRunning(pid)) continue;
        try {
            process.kill(pid, 'SIGKILL');
            killed += 1;
        } catch {
            // Gone already.
        }
    }
    return killed;
}

/** How a child was stopped, for the log. */
export interface StopOutcome {
    readonly ms: number;
    /** `asked`: it exited by itself after being asked; `killed`: its tree was killed. */
    readonly how: 'gone' | 'asked' | 'killed';
    /** Processes under it still running after it exited, then killed (not on Windows). */
    readonly leftovers: number;
}

/**
 * Stops a child and everything it started: `ask()` asks it to exit (an IPC message, or SIGTERM;
 * returns false when it could not ask), then after `graceMs` (at once when it could not be
 * asked) its whole tree is killed. On macOS and Linux the processes under it when the stop
 * began that outlive it are killed too, so nothing it started is left behind.
 */
export async function stopChild(
    child: ChildProcess,
    ask: () => boolean,
    graceMs: number,
): Promise<StopOutcome> {
    const started = Date.now();
    const pid = child.pid;
    if (pid === undefined || child.exitCode !== null || child.signalCode !== null) {
        return { ms: 0, how: 'gone', leftovers: 0 };
    }
    const tree = await descendantsOf(pid);
    let how: StopOutcome['how'] = 'asked';
    let asked = false;
    try {
        asked = ask();
    } catch {
        asked = false;
    }
    if (!(await waitForExit(child, asked ? graceMs : 0))) {
        how = 'killed';
        await killTree(pid);
        await waitForExit(child, 3_000);
    }
    // Give what it stopped a moment to go, then kill whatever is left of its tree.
    const left = tree.filter(isRunning);
    if (left.length > 0) await new Promise((resolve) => setTimeout(resolve, 200));
    const leftovers = killStill(left);
    return { ms: Date.now() - started, how, leftovers };
}

/** Ends a child and everything it started: SIGTERM (on Windows its tree at once), then kill. */
export async function terminate(child: ChildProcess, graceMs = 8_000): Promise<void> {
    await stopChild(
        child,
        () => {
            // A process with no window ignores `taskkill` without /F: kill its tree at once.
            if (process.platform === 'win32') return false;
            return child.kill('SIGTERM');
        },
        graceMs,
    );
}

/** The command line of `pid`, or null when it cannot be read (gone, or not allowed). */
export async function commandLineOf(pid: number): Promise<string | null> {
    if (!isRunning(pid)) return null;
    if (process.platform === 'win32') {
        const ps = await run(
            'powershell.exe',
            [
                '-NoProfile',
                '-NonInteractive',
                '-Command',
                `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`,
            ],
            { timeoutMs: 10_000 },
        );
        const line = ps.stdout.trim();
        return line === '' ? null : line;
    }
    if (process.platform === 'linux') {
        try {
            const raw = await readFile(`/proc/${pid}/cmdline`, 'utf8');
            const line = raw.split('\0').join(' ').trim();
            if (line !== '') return line;
        } catch {
            // Not readable: ask ps.
        }
    }
    const ps = await run('ps', ['-p', String(pid), '-o', 'command='], { timeoutMs: 3_000 });
    const line = ps.stdout.trim();
    return line === '' ? null : line;
}

/** Which pid listens on `port` (127.0.0.1 or any address), or null when unknown. */
export async function pidListeningOn(port: number): Promise<number | null> {
    if (process.platform === 'win32') {
        const netstat = await run('netstat', ['-ano', '-p', 'TCP'], { timeoutMs: 4_000 });
        const line = netstat.stdout
            .split(/\r?\n/)
            .find((row) => row.includes(`:${port} `) && /LISTENING/i.test(row));
        const pid = Number(line?.trim().split(/\s+/).at(-1));
        return Number.isInteger(pid) && pid > 0 ? pid : null;
    }
    const lsof = await run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fp'], {
        timeoutMs: 4_000,
    });
    const fromLsof = Number(/^p(\d+)/m.exec(lsof.stdout)?.[1]);
    if (Number.isInteger(fromLsof) && fromLsof > 0) return fromLsof;
    if (process.platform !== 'linux') return null;
    const ss = await run('ss', ['-ltnpH', `sport = :${port}`], { timeoutMs: 4_000 });
    const fromSs = Number(/pid=(\d+)/.exec(ss.stdout)?.[1]);
    return Number.isInteger(fromSs) && fromSs > 0 ? fromSs : null;
}

/** Normalises a path for a case- and slash-insensitive search in a command line. */
export const pathKey = (path: string): string => path.replace(/\\/g, '/').toLowerCase();
