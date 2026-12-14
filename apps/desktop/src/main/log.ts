import {
    closeSync,
    existsSync,
    openSync,
    readdirSync,
    readSync,
    renameSync,
    statSync,
    unlinkSync,
    writeSync,
} from 'node:fs';
import { join } from 'node:path';
import { logsDir } from './paths.js';

// Log files in the logs folder: `main.log`, `database.log`, `api.log`, `worker-<name>.log`. A
// file from an earlier day is renamed `<name>.<YYYY-MM-DD>.log` when the next line is written;
// files older than seven days are deleted. Every line goes through the mask first: the values
// of every secret the app knows (tokens, keys, passwords) never reach a file.

/** How long rotated logs are kept. */
export const KEEP_LOG_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;
const MASK = '••••••••';

/** Every secret value the app knows; masked in every line before it is written. */
const secrets = new Set<string>();

/** Adds a value to mask from now on (ignores short or empty values). */
export function maskSecret(value: string | null | undefined): void {
    if (value !== null && value !== undefined && value.length >= 8) secrets.add(value);
}

/** `text` with every known secret value replaced. */
export function masked(text: string): string {
    let out = text;
    for (const secret of secrets) if (out.includes(secret)) out = out.split(secret).join(MASK);
    return out;
}

const day = (date: Date) => date.toISOString().slice(0, 10);
const time = (date: Date) => date.toISOString().slice(11, 23);

/** One log file, appended line by line. */
export class LogFile {
    private fd: number | null = null;
    private openDay = '';

    constructor(readonly name: string) {}

    get path(): string {
        return join(logsDir(), `${this.name}.log`);
    }

    /** Writes `line` with the time and a tag; masks secrets first. */
    write(tag: string, line: string): void {
        const now = new Date();
        this.ensureOpen(now);
        if (this.fd === null) return;
        const text = masked(line.replace(/\r?\n$/, ''));
        try {
            writeSync(this.fd, `${time(now)} ${tag.padEnd(5)} ${text}\n`);
        } catch {
            // A full disk must not take the app down.
        }
    }

    /** Writes each line of a chunk of a child's output. */
    writeChunk(tag: string, chunk: string): void {
        for (const line of chunk.split(/\r?\n/)) if (line.trim() !== '') this.write(tag, line);
    }

    /** The last `count` lines (at most the last 256 KB). */
    tail(count: number): string[] {
        if (!existsSync(this.path)) return [];
        const size = statSync(this.path).size;
        const length = Math.min(size, 256 * 1024);
        const buffer = Buffer.alloc(length);
        const fd = openSync(this.path, 'r');
        try {
            readSync(fd, buffer, 0, length, size - length);
        } finally {
            closeSync(fd);
        }
        const lines = buffer
            .toString('utf8')
            .split('\n')
            .filter((line) => line !== '');
        if (length < size) lines.shift();
        return lines.slice(-count);
    }

    close(): void {
        if (this.fd !== null) closeSync(this.fd);
        this.fd = null;
    }

    private ensureOpen(now: Date): void {
        const today = day(now);
        if (this.fd !== null && this.openDay === today) return;
        this.close();
        try {
            if (existsSync(this.path)) {
                const written = day(statSync(this.path).mtime);
                if (written !== today) {
                    renameSync(this.path, join(logsDir(), `${this.name}.${written}.log`));
                }
            }
            this.fd = openSync(this.path, 'a', 0o600);
            this.openDay = today;
        } catch {
            this.fd = null;
        }
    }
}

/** Deletes rotated logs older than `KEEP_LOG_DAYS`. */
export function pruneLogs(): void {
    const cutoff = Date.now() - KEEP_LOG_DAYS * DAY_MS;
    for (const entry of readdirSync(logsDir())) {
        if (!entry.endsWith('.log')) continue;
        const path = join(logsDir(), entry);
        try {
            if (statSync(path).mtimeMs < cutoff) unlinkSync(path);
        } catch {
            // Gone already.
        }
    }
}

/** The app's own log. */
export const mainLog = new LogFile('main');

/** Writes to the app's own log (and, in development, to the console). */
export function log(message: string): void {
    mainLog.write('app', message);
    if (process.env['LANDED_DESKTOP_DEBUG'] === '1') console.log(masked(message));
}
