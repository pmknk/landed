import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { LogFile, log, maskSecret } from './log.js';
import { userDataDir } from './paths.js';
import { recordApi, runsScript, stopLeftover } from './leftovers.js';
import { isRunning, stopChild } from './processes.js';
import { apiMain, childEnv, migrateScript, nodeBinary, runtimeDir, webDir } from './runtime.js';
import { SecretKey, persistentSecret } from './store.js';

// The API (and the web app it serves) as a child process on the bundled Node, and the
// migrations before it (tools/db-migrate.mjs, the same script `npm run db:migrate` runs).

export const apiLog = new LogFile('api');

/** The secret the API accepts on `/api/desktop/session`: new at every launch, never stored. */
export const desktopSecret = randomBytes(32).toString('base64url');
maskSecret(desktopSecret);

/** Runs every pending migration; resolves with the contexts it went through. */
export function runMigrations(databaseUrl: string): Promise<number> {
    return new Promise((resolve, reject) => {
        const child = spawn(nodeBinary(), [migrateScript()], {
            cwd: runtimeDir(),
            env: childEnv({ LANDED_DATABASE_URL: databaseUrl }),
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        });
        let contexts = 0;
        let lastError = '';
        child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
            apiLog.writeChunk('migr', chunk);
            contexts += chunk.split('\n').filter((line) => line.startsWith('Migrated ')).length;
        });
        child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
            apiLog.writeChunk('migr', chunk);
            const lines = chunk.trim().split('\n');
            lastError = lines.find((line) => /error/i.test(line))?.trim() ?? lastError;
        });
        child.on('error', (error) => reject(error));
        child.on('exit', (code) => {
            if (code === 0) resolve(contexts);
            else
                reject(
                    new Error(
                        lastError || `the migrations stopped with exit code ${code ?? 'null'}`,
                    ),
                );
        });
    });
}

export interface ApiOptions {
    readonly port: number;
    /** `127.0.0.1`, or `0.0.0.0` when the person allows their network. */
    readonly host: string;
    readonly databaseUrl: string;
    /** Whether "Create an account" is open: only until the local Owner exists. */
    readonly signup: boolean;
}

let child: ChildProcess | null = null;
let stopping = false;
/** Called when the API stops without being asked to. */
let onCrash: ((code: number | null) => void) | null = null;

export const apiOrigin = (port: number): string => `http://127.0.0.1:${port}`;

/** Where 0.1.4 and earlier kept the API's pid (now in processes.json, leftovers.ts). */
const oldPidFile = () => join(userDataDir(), 'api.pid');

/** How long the API gets to close (its connections, the database pool) before it is killed. */
const STOP_GRACE_MS = 3_000;

/**
 * An API left running by an earlier run of the app (0.1.4 and earlier kept its pid in
 * api.pid) holds the port: stop it. Only a process whose command line is our API's is stopped.
 */
async function stopOldPidFileApi(): Promise<void> {
    let pid: number;
    try {
        pid = Number(readFileSync(oldPidFile(), 'utf8').trim());
    } catch {
        return;
    }
    rmSync(oldPidFile(), { force: true });
    if (!Number.isInteger(pid) || pid <= 0 || !isRunning(pid)) return;
    if (!(await runsScript(pid, apiMain()))) return;
    log(`An API from an earlier run is still running (PID ${pid}); stopping it.`);
    await stopLeftover(pid, 'the API');
}

/** Starts the API and waits until `/api/health` answers (60 s at most). */
export async function startApi(
    options: ApiOptions,
    crashed: (code: number | null) => void,
): Promise<void> {
    const pageFrameKey = persistentSecret(SecretKey.PageFrameKey);
    await stopOldPidFileApi();
    stopping = false;
    onCrash = crashed;
    const started = spawn(nodeBinary(), [apiMain()], {
        cwd: runtimeDir(),
        env: childEnv({
            NODE_ENV: 'production',
            LANDED_DATABASE_URL: options.databaseUrl,
            LANDED_API_PORT: String(options.port),
            LANDED_API_HOST: options.host,
            LANDED_PUBLIC_URL: apiOrigin(options.port),
            LANDED_SIGNUP: options.signup ? 'on' : 'off',
            LANDED_TRUSTED_PROXIES: 'loopback',
            LANDED_PAGE_FRAME_KEY: pageFrameKey,
            LANDED_DESKTOP_SECRET: desktopSecret,
            LANDED_WEB_DIR: webDir(),
        }),
        // The IPC channel only tells the API when the app is gone (apps/api/src/main.ts).
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        windowsHide: true,
    });
    child = started;
    if (started.pid !== undefined) recordApi(started.pid);
    const recent: string[] = [];
    const keep = (chunk: string) => {
        recent.push(...chunk.split('\n').filter((line) => line.trim() !== ''));
        if (recent.length > 30) recent.splice(0, recent.length - 30);
    };
    started.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
        apiLog.writeChunk('api', chunk);
        keep(chunk);
    });
    started.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
        apiLog.writeChunk('api', chunk);
        keep(chunk);
    });
    let exited: number | null | undefined;
    started.on('exit', (code) => {
        exited = code;
        apiLog.write('api', `exited with code ${code ?? 'null'}`);
        if (child === started) {
            child = null;
            recordApi(null);
        }
        if (!stopping) onCrash?.(code);
    });
    started.on('error', (error) => apiLog.write('api', `could not start: ${error.message}`));

    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
        if (exited !== undefined) {
            const reason = recent.filter((line) => /error|refused|invalid/i.test(line)).at(-1);
            throw new Error(reason ?? `the API stopped with exit code ${exited ?? 'null'}`);
        }
        try {
            const response = await fetch(`${apiOrigin(options.port)}/api/health`, {
                signal: AbortSignal.timeout(2_000),
            });
            if (response.ok) return;
        } catch {
            // Not listening yet.
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error('the API did not answer within 60 seconds');
}

/** Stops the API; resolves once it exited. */
export async function stopApi(): Promise<void> {
    stopping = true;
    const running = child;
    child = null;
    if (running === null) return;
    log('Stopping the API.');
    const outcome = await stopChild(
        running,
        () => {
            // Asked over its channel it closes at once (apps/api/src/main.ts); else SIGTERM.
            if (running.connected) {
                running.send({ type: 'landed-api-stop' });
                return true;
            }
            return process.platform !== 'win32' && running.kill('SIGTERM');
        },
        STOP_GRACE_MS,
    );
    log(
        `The API stopped in ${outcome.ms} ms (${outcome.how === 'killed' ? 'did not exit in time: killed' : 'exited when asked'}).`,
    );
}

export const apiRunning = (): boolean => child !== null;
