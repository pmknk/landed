import { execFile, spawn, type ChildProcess } from 'node:child_process';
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

/** Ends a child and everything it started: SIGTERM (taskkill /T on Windows), then SIGKILL. */
export function terminate(child: ChildProcess, graceMs = 8_000): Promise<void> {
    return new Promise((done) => {
        if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) {
            done();
            return;
        }
        const pid = child.pid;
        const timer = setTimeout(() => {
            if (process.platform === 'win32') {
                spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
            } else {
                child.kill('SIGKILL');
            }
        }, graceMs);
        child.once('exit', () => {
            clearTimeout(timer);
            done();
        });
        if (process.platform === 'win32') {
            spawn('taskkill', ['/pid', String(pid), '/T'], { windowsHide: true });
        } else {
            child.kill('SIGTERM');
        }
    });
}
