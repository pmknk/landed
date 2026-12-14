import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { log } from './log.js';
import { userDataDir } from './paths.js';
import { commandLineOf, isRunning, killTree, pathKey, waitForPidGone } from './processes.js';

// The processes Landed Desktop started (the API, each worker) by pid, in <userData>/processes.json,
// so the next start can stop what an earlier run left behind (the app was killed, or crashed,
// or Windows ended it before it stopped them). A pid is only acted on when its command line is
// still ours: a pid of a process that ended may belong to another program by now.

const file = () => join(userDataDir(), 'processes.json');

interface Recorded {
    api: number | null;
    workers: Record<string, number>;
}

function read(): Recorded {
    try {
        const raw = JSON.parse(readFileSync(file(), 'utf8')) as Partial<Recorded>;
        return {
            api: typeof raw.api === 'number' ? raw.api : null,
            workers:
                typeof raw.workers === 'object' && raw.workers !== null
                    ? Object.fromEntries(
                          Object.entries(raw.workers).filter(
                              (entry): entry is [string, number] => typeof entry[1] === 'number',
                          ),
                      )
                    : {},
        };
    } catch {
        return { api: null, workers: {} };
    }
}

function write(recorded: Recorded): void {
    try {
        if (recorded.api === null && Object.keys(recorded.workers).length === 0) {
            rmSync(file(), { force: true });
            return;
        }
        writeFileSync(file(), `${JSON.stringify(recorded)}\n`, { mode: 0o600 });
    } catch (error) {
        log(`Could not write ${file()}: ${String(error)}`);
    }
}

export function recordApi(pid: number | null): void {
    write({ ...read(), api: pid });
}

export function recordWorker(name: string, pid: number | null): void {
    const recorded = read();
    const workers = { ...recorded.workers };
    if (pid === null) delete workers[name];
    else workers[name] = pid;
    write({ ...recorded, workers });
}

const capitalised = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Whether `pid` runs our `script` (the API's or the CLI's main.js), by its command line. */
export async function runsScript(pid: number, script: string, word?: string): Promise<boolean> {
    const line = await commandLineOf(pid);
    if (line === null) return false;
    const key = pathKey(line);
    return key.includes(pathKey(script)) && (word === undefined || key.includes(` ${word}`));
}

/** Stops a leftover process of ours: its whole tree, then waits for it to go (5 s at most). */
export async function stopLeftover(pid: number, what: string): Promise<boolean> {
    const started = Date.now();
    await killTree(pid);
    const gone = await waitForPidGone(pid, 5_000);
    log(
        gone
            ? `Stopped ${what} left by an earlier run (PID ${pid}) in ${Date.now() - started} ms.`
            : `${what} left by an earlier run (PID ${pid}) is still running after 5 s.`,
    );
    return gone;
}

/**
 * Stops the API and the workers an earlier run left running (only when each pid still runs our
 * own script), then forgets them. Resolves with what it stopped.
 */
export async function stopRecordedLeftovers(scripts: {
    readonly api: string;
    readonly cli: string;
}): Promise<string[]> {
    const recorded = read();
    const stopped: string[] = [];
    const candidates: { pid: number; what: string; script: string; word?: string }[] = [];
    if (recorded.api !== null)
        candidates.push({ pid: recorded.api, what: 'the API', script: scripts.api });
    for (const [name, pid] of Object.entries(recorded.workers)) {
        candidates.push({ pid, what: `worker ${name}`, script: scripts.cli, word: 'worker' });
    }
    await Promise.all(
        candidates.map(async ({ pid, what, script, word }) => {
            if (!isRunning(pid)) return;
            if (!(await runsScript(pid, script, word))) {
                log(`PID ${pid} (${what} of an earlier run) is another program now; left alone.`);
                return;
            }
            log(
                `${capitalised(what)} of an earlier run is still running (PID ${pid}); stopping it.`,
            );
            if (await stopLeftover(pid, what)) stopped.push(what);
        }),
    );
    write({ api: null, workers: {} });
    return stopped;
}
