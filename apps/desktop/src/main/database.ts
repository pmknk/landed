import EmbeddedPostgres from 'embedded-postgres';
import type { ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { LogFile, log } from './log.js';
import { databaseDir, databaseExists } from './paths.js';
import {
    commandLineOf,
    descendantsOf,
    isRunning,
    killStill,
    killTree,
    pathKey,
    pidListeningOn,
    portIsFree,
    run,
    waitForPidGone,
    whoListensOn,
} from './processes.js';
import { SecretKey, persistentSecret } from './store.js';

// The embedded Postgres (17, from the `embedded-postgres` binaries for this platform): its data
// in <data folder>/db, created with initdb on first run, listening only on 127.0.0.1 at the
// database port (54329 unless changed), with a random password kept in the app's secrets.

export const DATABASE_NAME = 'landed';
const DATABASE_USER = 'landed';

export const databaseLog = new LogFile('database');

/** Why the database did not start, for the startup window. */
export class DatabaseStartError extends Error {
    constructor(
        message: string,
        /** Set when another program holds the port. */
        readonly portInUse: {
            readonly port: number;
            readonly by: string | null;
            /** A Landed database (ours) holds it: "Stop it and retry" may stop it. */
            readonly ours: boolean;
        } | null,
    ) {
        super(message);
        this.name = 'DatabaseStartError';
    }
}

let server: EmbeddedPostgres | null = null;
let serverPort = 0;

/** The connection URL of the running database (holds the password: never log it). */
export function databaseUrl(): string {
    const password = encodeURIComponent(persistentSecret(SecretKey.DatabasePassword));
    return `postgres://${DATABASE_USER}:${password}@127.0.0.1:${serverPort}/${DATABASE_NAME}`;
}

/** The embedded Postgres binaries for this machine (`pg_ctl`, `postgres`), as the package finds them. */
async function binaries(): Promise<{ readonly pg_ctl: string; readonly postgres: string }> {
    const entry = createRequire(import.meta.url).resolve('embedded-postgres');
    const module = (await import(pathToFileURL(join(dirname(entry), 'binary.js')).href)) as {
        default: () => Promise<{ pg_ctl: string; postgres: string }>;
    };
    return module.default();
}

/** Runs `pg_ctl stop` on the data folder in `mode`; resolves whether it stopped in time. */
async function pgCtlStop(mode: 'fast' | 'immediate', seconds: number): Promise<boolean> {
    let pgCtl: string;
    try {
        pgCtl = (await binaries()).pg_ctl;
    } catch (error) {
        databaseLog.write('db', `pg_ctl not found: ${String(error)}`);
        return false;
    }
    const result = await run(
        pgCtl,
        ['stop', '-D', databaseDir(), '-m', mode, '-w', '-t', String(seconds)],
        { timeoutMs: (seconds + 3) * 1000 },
    );
    const text = `${result.stdout}\n${result.stderr}`.trim().split('\n').filter(Boolean).at(-1);
    databaseLog.write(
        'db',
        `pg_ctl stop -m ${mode}: exit ${result.code ?? 'null'}${text ? ` (${text})` : ''}`,
    );
    return result.code === 0;
}

/**
 * Stops the Postgres whose postmaster is `pid` on our data folder: `pg_ctl stop -m fast` (5 s),
 * then `-m immediate` (3 s), then its process tree is killed. Each step and its time is logged.
 */
async function stopPostgres(pid: number, why: string): Promise<void> {
    const started = Date.now();
    const tree = await descendantsOf(pid);
    let how = 'fast';
    if (!((await pgCtlStop('fast', 5)) && (await waitForPidGone(pid, 2_000)))) {
        how = 'immediate';
        if (!((await pgCtlStop('immediate', 3)) && (await waitForPidGone(pid, 2_000)))) {
            how = 'killed';
            await killTree(pid);
            await waitForPidGone(pid, 3_000);
        }
    }
    const leftovers = killStill(tree);
    log(
        `The database (${why}, PID ${pid}) stopped in ${Date.now() - started} ms (${how}${leftovers > 0 ? `, ${leftovers} leftover postgres processes killed` : ''}).`,
    );
}

/**
 * Whether `pid` is a Postgres on our data folder, by its command line: `unknown` when the
 * command line cannot be read (on Windows it is read with PowerShell, which may be blocked).
 */
async function postgresVerdict(pid: number): Promise<'ours' | 'foreign' | 'unknown'> {
    const line = await commandLineOf(pid);
    if (line === null) return isRunning(pid) ? 'unknown' : 'foreign';
    const key = pathKey(line);
    return key.includes('postgres') && key.includes(pathKey(databaseDir())) ? 'ours' : 'foreign';
}

const isOurPostgres = async (pid: number): Promise<boolean> =>
    (await postgresVerdict(pid)) === 'ours';

/** The pid in our `postmaster.pid` and its port, or null when there is none. */
function postmasterPid(): { readonly pid: number; readonly port: number } | null {
    const pidFile = join(databaseDir(), 'postmaster.pid');
    if (!existsSync(pidFile)) return null;
    const [pidLine, , , portLine] = readFileSync(pidFile, 'utf8').split(/\r?\n/);
    return { pid: Number(pidLine), port: Number(portLine) };
}

/**
 * A Postgres left running by an earlier run of the app holds our data folder and maybe the
 * port: stop it (only when the pid in `postmaster.pid` is a Postgres on our data folder). A
 * `postmaster.pid` whose pid is gone, or belongs to another program by now, is removed: Postgres
 * would otherwise refuse to start, taking the other program for another Postgres.
 */
export async function stopLeftoverServer(): Promise<void> {
    const found = postmasterPid();
    if (found === null) return;
    const pidFile = join(databaseDir(), 'postmaster.pid');
    const { pid } = found;
    if (!Number.isInteger(pid) || pid <= 0 || !isRunning(pid)) {
        log(`Removed a stale postmaster.pid (PID ${String(pid)} is not running).`);
        rmSync(pidFile, { force: true });
        return;
    }
    if (!(await isOurPostgres(pid))) {
        log(
            `postmaster.pid names PID ${pid}, which is not our database now; removed the stale file.`,
        );
        rmSync(pidFile, { force: true });
        return;
    }
    log(
        `A database from an earlier run is still running (PID ${pid}, port ${found.port}); stopping it.`,
    );
    await stopPostgres(pid, 'left by an earlier run');
    if (!isRunning(pid)) rmSync(pidFile, { force: true });
}

/** What holds the database port: ours (a Postgres on our data folder) or another program. */
export async function databasePortHolder(
    port: number,
): Promise<{ readonly pid: number | null; readonly ours: boolean; readonly by: string | null }> {
    const pid = await pidListeningOn(port);
    const by = await whoListensOn(port);
    return { pid, ours: pid !== null && (await isOurPostgres(pid)), by };
}

/** Stops a Postgres of ours that holds the port ("Stop it and retry"). */
export async function stopOurPostgresOn(port: number): Promise<void> {
    const holder = await databasePortHolder(port);
    if (holder.pid === null || !holder.ours) return;
    await stopPostgres(holder.pid, `holding port ${port}`);
}

/**
 * Starts the database on `port`: stops a leftover one of ours, refuses a port another program
 * holds, runs initdb the first time, starts Postgres and creates the `landed` database.
 */
export async function startDatabase(port: number): Promise<{ initialised: boolean }> {
    await stopLeftoverServer();
    if (!(await portIsFree(port))) {
        const holder = await databasePortHolder(port);
        throw new DatabaseStartError(
            holder.ours
                ? `Port ${port} is held by a Landed database that is still running`
                : `Port ${port} is already used by another program`,
            { port, by: holder.by, ours: holder.ours },
        );
    }
    const password = persistentSecret(SecretKey.DatabasePassword);
    const initialised = !databaseExists();
    const lines: string[] = [];
    server = new EmbeddedPostgres({
        databaseDir: databaseDir(),
        port,
        user: DATABASE_USER,
        password,
        authMethod: 'scram-sha-256',
        persistent: true,
        autoRehydrateSymlinks: true,
        initdbFlags: ['--encoding=UTF8'],
        postgresFlags: [
            '-c',
            'listen_addresses=127.0.0.1',
            // No Unix socket: nothing shared with another Postgres in /tmp.
            '-c',
            'unix_socket_directories=',
        ],
        onLog: (message: string) => {
            databaseLog.writeChunk('db', message);
            for (const line of message.split('\n')) if (line.trim() !== '') lines.push(line);
            if (lines.length > 50) lines.splice(0, lines.length - 50);
        },
        onError: (error: unknown) => databaseLog.write('db', `error: ${String(error)}`),
    });
    serverPort = port;
    try {
        if (initialised) {
            databaseLog.write('db', `initdb ${databaseDir()}`);
            await server.initialise();
        }
        databaseLog.write('db', `starting embedded Postgres on 127.0.0.1:${port}`);
        await server.start();
    } catch (error) {
        const output = lines.join('\n');
        server = null;
        if (/could not bind|already in use/i.test(output)) {
            const holder = await databasePortHolder(port);
            throw new DatabaseStartError(`Port ${port} is already used by another program`, {
                port,
                by: holder.by,
                ours: holder.ours,
            });
        }
        const last = lines.filter((line) => /FATAL|ERROR|error/.test(line)).at(-1) ?? lines.at(-1);
        throw new DatabaseStartError(
            last ??
                (error instanceof Error
                    ? error.message
                    : 'Postgres stopped right after it started'),
            null,
        );
    }
    await ensureDatabase(port, password);
    return { initialised };
}

/** Creates the `landed` database when it is not there yet. */
async function ensureDatabase(port: number, password: string): Promise<void> {
    const client = new pg.Client({
        host: '127.0.0.1',
        port,
        user: DATABASE_USER,
        password,
        database: 'postgres',
    });
    await client.connect();
    try {
        const found = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
            DATABASE_NAME,
        ]);
        if (found.rowCount === 0) {
            await client.query(`CREATE DATABASE ${client.escapeIdentifier(DATABASE_NAME)}`);
            databaseLog.write('db', `created database ${DATABASE_NAME}`);
        }
    } finally {
        await client.end();
    }
}

/**
 * Stops the database: `pg_ctl stop -m fast` (5 s), then `-m immediate`, then its process tree is
 * killed (stopPostgres); resolves once it is down.
 */
export async function stopDatabase(): Promise<void> {
    const running = server;
    server = null;
    if (running === null) return;
    // embedded-postgres keeps the postmaster as `process`; once it is stopped here its own
    // exit hook must find nothing left to stop.
    const holder = running as unknown as { process?: ChildProcess };
    const pid = holder.process?.pid ?? postmasterPid()?.pid;
    databaseLog.write('db', 'stopping');
    if (pid !== undefined && Number.isInteger(pid) && isRunning(pid)) {
        await stopPostgres(pid, 'quitting');
    }
    holder.process = undefined;
}

export const databaseRunning = (): boolean => server !== null;
