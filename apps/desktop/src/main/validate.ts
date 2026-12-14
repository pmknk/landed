import { isAbsolute } from 'node:path';
import {
    LOCAL_WORKER_BATCH,
    LOCAL_WORKER_NAME_PATTERN,
    SecretName,
    type AddLocalWorkersInput,
    type DesktopPreferences,
    type LocalWorkerSettings,
} from '@landed/contracts';

// Every value the pages send over IPC is checked here before the main process uses it.

export class InvalidInput extends Error {
    constructor(what: string) {
        super(`Invalid ${what}.`);
        this.name = 'InvalidInput';
    }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

export function workerName(value: unknown): string {
    if (typeof value !== 'string' || !LOCAL_WORKER_NAME_PATTERN.test(value))
        throw new InvalidInput('worker name');
    return value;
}

export function folderPath(value: unknown): string {
    if (
        typeof value !== 'string' ||
        value.length > 4096 ||
        !isAbsolute(value) ||
        value.includes('\0')
    ) {
        throw new InvalidInput('folder');
    }
    return value;
}

export function workerSettings(value: unknown): LocalWorkerSettings {
    if (!isRecord(value)) throw new InvalidInput('worker settings');
    const { allowTerminal, startWithLanded, pagesDirs } = value;
    if (typeof allowTerminal !== 'boolean' || typeof startWithLanded !== 'boolean') {
        throw new InvalidInput('worker settings');
    }
    if (!Array.isArray(pagesDirs) || pagesDirs.length > 20) throw new InvalidInput('pages folders');
    return { allowTerminal, startWithLanded, pagesDirs: [...new Set(pagesDirs.map(folderPath))] };
}

export function addWorkersInput(value: unknown): AddLocalWorkersInput {
    if (!isRecord(value)) throw new InvalidInput('worker');
    const count = value['count'];
    if (
        typeof count !== 'number' ||
        !Number.isInteger(count) ||
        count < LOCAL_WORKER_BATCH.min ||
        count > LOCAL_WORKER_BATCH.max
    ) {
        throw new InvalidInput('number of workers');
    }
    return { name: workerName(value['name']), count, settings: workerSettings(value['settings']) };
}

export function preferences(value: unknown): DesktopPreferences {
    if (!isRecord(value)) throw new InvalidInput('preferences');
    const out: { startAtLogin?: boolean; keepInTray?: boolean; autoUpdate?: boolean } = {};
    for (const key of ['startAtLogin', 'keepInTray', 'autoUpdate'] as const) {
        const given = value[key];
        if (given === undefined) continue;
        if (typeof given !== 'boolean') throw new InvalidInput(key);
        out[key] = given;
    }
    return out;
}

export function port(value: unknown): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1024 || value > 65535) {
        throw new InvalidInput('port');
    }
    return value;
}

export function bool(value: unknown, what: string): boolean {
    if (typeof value !== 'boolean') throw new InvalidInput(what);
    return value;
}

export function text(value: unknown, what: string, max = 500): string {
    if (typeof value !== 'string' || value.length > max) throw new InvalidInput(what);
    return value;
}

/** A worker secret's name (upper case, digits, underscores). */
export function secretName(value: unknown): string {
    const parsed = SecretName.safeParse(value);
    if (!parsed.success) throw new InvalidInput('secret name');
    return parsed.data;
}

/** A worker secret's value: some text, one line or more, at most 64 KB. */
export function secretValue(value: unknown): string {
    if (
        typeof value !== 'string' ||
        value === '' ||
        value.length > 65_536 ||
        value.includes('\0')
    ) {
        throw new InvalidInput('secret value');
    }
    return value;
}
