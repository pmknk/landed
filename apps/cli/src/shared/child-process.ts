import { execFile, spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { createInterface } from 'node:readline';
import { checkCommandLine, windowsLaunch, type ChildLaunch } from './command-line';

// Child processes of jobs: started without a shell (an argument array), in their own process
// group so a stop reaches everything they started, and read line by line. Before a start the
// command line is measured (`command-line.ts`): one that the system would refuse (Windows:
// 32,767 characters, 8,191 through cmd.exe; elsewhere 128 KiB per argument and ARG_MAX) fails
// with a sentence that names the argument, never a bare ENAMETOOLONG. On Windows an npm `.cmd`
// shim starts its real entry (node with the script, or its .exe), not cmd.exe.

/** How long a stopped child gets to exit after SIGTERM before it is killed. */
const KILL_AFTER_MS = 5_000;

/** The variables a job's child never sees: the worker's token and connection. */
const WORKER_VARIABLES = ['LANDED_TOKEN', 'LANDED_HOST', 'LANDED_API', 'LANDED_TOOLS_KEY'];

/**
 * The environment of a job's child: the worker's own, which carries its Claude login or
 * `ANTHROPIC_API_KEY`, without the worker's token, plus `extra`.
 */
export function childEnv(extra: Readonly<Record<string, string>> = {}): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const name of WORKER_VARIABLES) delete env[name];
    return { ...env, ...extra };
}

/**
 * Every process this worker started that may still run (jobs' children, `claude mcp list`, MCP
 * servers it checks), by pid, so a stopping worker can end them all (`killAllChildren`)
 * instead of leaving them behind or being kept alive by their pipes.
 */
const livePids = new Set<number>();

/** Remembers a child the worker started (`runChild` does this itself). */
export function trackPid(pid: number | null | undefined): void {
    if (typeof pid === 'number') livePids.add(pid);
}

/** Forgets a child once it exited. */
export function untrackPid(pid: number | null | undefined): void {
    if (typeof pid === 'number') livePids.delete(pid);
}

/** How many children the worker has started that may still run (the soak check reads it). */
export const trackedChildCount = (): number => livePids.size;

/**
 * Ends every child the worker started and everything under each (Windows: `taskkill /T /F`),
 * waiting at most `ms`. For a worker that stops: nothing it started outlives it.
 */
export async function killAllChildren(ms = 3_000): Promise<void> {
    const pids = [...livePids];
    livePids.clear();
    if (pids.length === 0) return;
    await Promise.race([
        Promise.all(pids.map((pid) => killProcessTree(pid, 0))),
        new Promise((resolve) => setTimeout(resolve, ms).unref()),
    ]);
}

/** Stops a child and all it started: SIGTERM to its group, then SIGKILL if it lingers. */
export function stopProcessTree(child: ChildProcess): void {
    if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return;
    const pid = child.pid;
    if (process.platform === 'win32') {
        // No process groups on Windows: taskkill ends the child and everything it started.
        void killProcessTree(pid);
        return;
    }
    const signal = (name: NodeJS.Signals) => {
        try {
            process.kill(-pid, name);
        } catch {
            // Already gone.
        }
    };
    signal('SIGTERM');
    const timer = setTimeout(() => signal('SIGKILL'), KILL_AFTER_MS);
    timer.unref();
    child.once('exit', () => clearTimeout(timer));
}

/** The command that ends a process and everything it started, on Windows. */
export function treeKillCommand(pid: number): { file: string; args: string[] } {
    return { file: 'taskkill', args: ['/pid', String(pid), '/T', '/F'] };
}

/** The ids of every process under `pid` (children, theirs…), from `ps`; none when it fails. */
function descendantsOf(pid: number): Promise<number[]> {
    return new Promise((resolve) => {
        execFile('ps', ['-A', '-o', 'pid=,ppid='], { timeout: 5_000 }, (error, stdout) => {
            if (error) return resolve([]);
            const children = new Map<number, number[]>();
            for (const line of stdout.split('\n')) {
                const [child, parent] = line.trim().split(/\s+/).map(Number);
                if (child === undefined || parent === undefined || Number.isNaN(parent)) continue;
                children.set(parent, [...(children.get(parent) ?? []), child]);
            }
            const out: number[] = [];
            const queue = [pid];
            while (queue.length > 0 && out.length < 1_000) {
                for (const child of children.get(queue.shift() as number) ?? []) {
                    out.push(child);
                    queue.push(child);
                }
            }
            resolve(out);
        });
    });
}

const alive = (pid: number): boolean => {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
};

/**
 * Ends a process and every process under it, for a child that is not in its own process group
 * (e.g. an MCP server the SDK started: `cmd.exe` → `uvx` → `python` on Windows, `uvx` →
 * `python` elsewhere): on Windows `taskkill /pid <pid> /T /F`; elsewhere SIGTERM to the process
 * and its descendants (found with `ps`), then SIGKILL to what is left after a second. Call it
 * while the process is still there: once it is gone its children cannot be found. Resolves
 * when done; never throws.
 */
export async function killProcessTree(pid: number, graceMs = 1_000): Promise<void> {
    if (process.platform === 'win32') {
        const { file, args } = treeKillCommand(pid);
        return new Promise((resolve) => {
            execFile(file, args, { windowsHide: true, timeout: 10_000 }, () => resolve());
        });
    }
    if (!alive(pid)) return;
    const tree = [pid, ...(await descendantsOf(pid))];
    const signal = (name: NodeJS.Signals) => {
        for (const one of tree) {
            try {
                process.kill(one, name);
            } catch {
                // Already gone.
            }
        }
    };
    if (graceMs > 0) {
        signal('SIGTERM');
        for (let wait = 0; wait < graceMs / 100 && tree.some(alive); wait += 1) {
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
    }
    if (tree.some(alive)) signal('SIGKILL');
}

/** How a child ended. */
export interface ChildExit {
    /** Its exit code, or null when a signal ended it. */
    readonly code: number | null;
    readonly signal: NodeJS.Signals | null;
    /** Whether it was stopped by `signal` or by the time limit. */
    readonly stopped: boolean;
    readonly timedOut: boolean;
    /** The error it could not start with (ENOENT when the program is not there). */
    readonly startError: NodeJS.ErrnoException | null;
}

export interface RunChildOptions {
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    /** Aborted when the job is stopped. */
    readonly signal: AbortSignal;
    readonly timeoutMs?: number;
    readonly onStdoutLine?: (line: string) => void;
    readonly onStderrLine?: (line: string) => void;
    /** Written to its stdin, which is then closed; stdin is empty otherwise. */
    readonly stdin?: string;
    /**
     * Windows: start it hidden (the default). A child that must show a window, such as the folder
     * dialog, needs false: a hidden start also hides the first window it opens.
     */
    readonly windowsHide?: boolean;
}

/** How `command args` starts here: as it is, or (Windows) an npm shim's real entry. */
export function launchOf(
    command: string,
    args: readonly string[],
    env: NodeJS.ProcessEnv,
    cwd: string,
): ChildLaunch {
    return process.platform === 'win32'
        ? windowsLaunch(command, args, env, cwd)
        : { file: command, args, verbatim: false, viaCmd: false };
}

/** A start error said plainly: a too-long command line names the system's limit. */
function startErrorOf(error: NodeJS.ErrnoException, command: string): NodeJS.ErrnoException {
    if (error.code !== 'ENAMETOOLONG' && error.code !== 'E2BIG') return error;
    const plain = new Error(
        `The command line of ${command} is too long for this system (${error.code}). Long text must go on stdin or in a file.`,
    ) as NodeJS.ErrnoException;
    plain.code = error.code;
    return plain;
}

/** Runs `command args` with no shell and resolves once it has exited and its output is read. */
export function runChild(
    command: string,
    args: readonly string[],
    options: RunChildOptions,
): Promise<ChildExit> {
    return new Promise((resolve) => {
        const notStarted = (startError: NodeJS.ErrnoException) =>
            resolve({ code: null, signal: null, stopped: false, timedOut: false, startError });
        const launch = launchOf(command, args, options.env, options.cwd);
        const tooLong = checkCommandLine(command, args, launch, options.env);
        if (tooLong !== null) {
            notStarted(tooLong);
            return;
        }
        const spawnOptions: SpawnOptions = {
            cwd: options.cwd,
            env: options.env,
            shell: false,
            detached: process.platform !== 'win32',
            stdio: ['pipe', 'pipe', 'pipe'],
            windowsHide: options.windowsHide ?? true,
            windowsVerbatimArguments: launch.verbatim,
        };
        let child: ChildProcess;
        try {
            child = spawn(launch.file, [...launch.args], spawnOptions);
        } catch (error) {
            notStarted(startErrorOf(error as NodeJS.ErrnoException, command));
            return;
        }
        let stopped = false;
        let timedOut = false;
        let startError: NodeJS.ErrnoException | null = null;
        const pid = child.pid;
        trackPid(pid);
        const onAbort = () => {
            stopped = true;
            stopProcessTree(child);
        };
        options.signal.addEventListener('abort', onAbort, { once: true });
        if (options.signal.aborted) onAbort();
        const timer =
            options.timeoutMs === undefined
                ? undefined
                : setTimeout(() => {
                      timedOut = true;
                      stopProcessTree(child);
                  }, options.timeoutMs);

        const reads: Promise<void>[] = [];
        const read = (stream: NodeJS.ReadableStream | null, onLine?: (line: string) => void) => {
            if (stream === null) return;
            const lines = createInterface({ input: stream, crlfDelay: Infinity });
            reads.push(
                new Promise((done) => {
                    lines.on('line', (line) => onLine?.(line));
                    lines.on('close', () => done());
                }),
            );
        };
        read(child.stdout, options.onStdoutLine);
        read(child.stderr, options.onStderrLine);
        child.stdin?.on('error', () => undefined);
        child.stdin?.end(options.stdin ?? '');

        child.on('error', (error: NodeJS.ErrnoException) => {
            startError = startErrorOf(error, command);
            if (child.pid !== undefined) return;
            // It never started: there is no exit to wait for.
            if (timer !== undefined) clearTimeout(timer);
            options.signal.removeEventListener('abort', onAbort);
            resolve({ code: null, signal: null, stopped, timedOut, startError });
        });
        child.on('close', (code, signal) => {
            untrackPid(pid);
            if (timer !== undefined) clearTimeout(timer);
            options.signal.removeEventListener('abort', onAbort);
            void Promise.all(reads).then(() =>
                resolve({ code, signal, stopped, timedOut, startError }),
            );
        });
    });
}
