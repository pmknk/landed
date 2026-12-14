import EmbeddedPostgres from 'embedded-postgres';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { LogFile, log } from './log.js';
import { databaseDir, databaseExists } from './paths.js';
import { isRunning, portIsFree, whoListensOn } from './processes.js';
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
        readonly portInUse: { readonly port: number; readonly by: string | null } | null,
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

/**
 * A Postgres left running by an earlier run of the app that crashed holds our data folder and
 * maybe the port: stop it first (its `postmaster.pid` names it and its port).
 */
async function stopLeftoverServer(port: number): Promise<void> {
    const pidFile = join(databaseDir(), 'postmaster.pid');
    if (!existsSync(pidFile)) return;
    const [pidLine, , , portLine] = readFileSync(pidFile, 'utf8').split('\n');
    const pid = Number(pidLine);
    if (!Number.isInteger(pid) || pid <= 0 || !isRunning(pid)) return;
    log(
        `A database from an earlier run is still running (PID ${pid}, port ${portLine}); stopping it.`,
    );
    try {
        process.kill(pid, process.platform === 'win32' ? undefined : 'SIGINT');
    } catch {
        return;
    }
    for (let waited = 0; waited < 15_000 && isRunning(pid); waited += 250) {
        await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (Number(portLine) === port) await new Promise((resolve) => setTimeout(resolve, 250));
}

/**
 * Starts the database on `port`: stops a leftover one of ours, refuses a port another program
 * holds, runs initdb the first time, starts Postgres and creates the `landed` database.
 */
export async function startDatabase(port: number): Promise<{ initialised: boolean }> {
    await stopLeftoverServer(port);
    if (!(await portIsFree(port))) {
        const by = await whoListensOn(port);
        throw new DatabaseStartError(`Port ${port} is already used by another program`, {
            port,
            by,
        });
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
            throw new DatabaseStartError(`Port ${port} is already used by another program`, {
                port,
                by: await whoListensOn(port),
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

/** Stops the database (a fast shutdown); resolves once it is down. */
export async function stopDatabase(): Promise<void> {
    const running = server;
    server = null;
    if (running === null) return;
    databaseLog.write('db', 'stopping');
    await running
        .stop()
        .catch((error: unknown) => databaseLog.write('db', `stop failed: ${String(error)}`));
}

export const databaseRunning = (): boolean => server !== null;
