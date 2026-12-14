import { safeStorage } from 'electron';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LocalWorkerSettings } from '@landed/contracts';
import { log, maskSecret } from './log.js';
import { userDataDir } from './paths.js';

// `desktop.json` in the userData folder: the app's settings and its local workers. Secrets
// (the database password, the page frame key, each worker's token) are in `desktop-secrets.json`,
// each encrypted with the operating system's protection (`safeStorage`: Keychain, DPAPI,
// libsecret).
//
// Not `secrets.json`: on Windows the userData folder `%APPDATA%\Landed` is the same folder as
// the `landed` command's config folder `%APPDATA%\landed` (file names are case-insensitive), and
// the command keeps its worker secrets in `secrets.json` there. Landed Desktop 0.1.0 used that
// name; `migrateSecretsFile` moves such a file once. A file in the command's format is never
// touched. Nothing else Landed Desktop writes in userData shares a name with the command's files.

/** The ports Landed Desktop uses unless the person changed them. */
export const DEFAULT_PORTS = { app: 4310, database: 54329 } as const;

export interface StoredWorker {
    readonly name: string;
    readonly workerId: string;
    readonly settings: LocalWorkerSettings;
    readonly createdAt: string;
    /** Stopped by the person: it stays stopped when the app opens again. */
    readonly stoppedByYou: boolean;
}

export interface DesktopSettings {
    readonly ports: { readonly app: number; readonly database: number };
    readonly lan: boolean;
    readonly startAtLogin: boolean;
    readonly keepInTray: boolean;
    readonly autoUpdate: boolean;
    /** The local Owner, once the welcome screen created the account. */
    readonly owner: { readonly email: string; readonly name: string } | null;
    readonly workspaceId: string | null;
    /** The person went past the setup checks once. */
    readonly setupSeen: boolean;
    /** A `claude` the person picked when it is not on PATH. */
    readonly claudePath: string | null;
    readonly workers: readonly StoredWorker[];
}

const DEFAULTS: DesktopSettings = {
    ports: DEFAULT_PORTS,
    lan: false,
    startAtLogin: false,
    keepInTray: true,
    autoUpdate: true,
    owner: null,
    workspaceId: null,
    setupSeen: false,
    claudePath: null,
    workers: [],
};

const settingsFile = () => join(userDataDir(), 'desktop.json');
const secretsFile = () => join(userDataDir(), 'desktop-secrets.json');
/** Where Landed Desktop 0.1.0 kept its secrets (the `landed` command's file on Windows). */
const oldSecretsFile = () => join(userDataDir(), 'secrets.json');

/** Writes `text` to `path` through a temporary file, so a crash never leaves half a file. */
function writeAtomically(path: string, text: string): void {
    const temporary = `${path}.tmp`;
    writeFileSync(temporary, text, { mode: 0o600 });
    renameSync(temporary, path);
}

let current: DesktopSettings | null = null;

export function settings(): DesktopSettings {
    if (current !== null) return current;
    try {
        const stored = JSON.parse(readFileSync(settingsFile(), 'utf8')) as Partial<DesktopSettings>;
        current = { ...DEFAULTS, ...stored, ports: { ...DEFAULTS.ports, ...stored.ports } };
    } catch {
        current = DEFAULTS;
    }
    return current;
}

export function updateSettings(
    change: (settings: DesktopSettings) => DesktopSettings,
): DesktopSettings {
    current = change(settings());
    writeAtomically(settingsFile(), `${JSON.stringify(current, null, 4)}\n`);
    return current;
}

type SecretFile = Record<string, string>;

/** The secrets, decrypted once at start (`loadSecrets`); written back encrypted on change. */
const cache = new Map<string, string>();
let writing: Promise<void> = Promise.resolve();

function readSecretFile(path: string = secretsFile()): SecretFile {
    if (!existsSync(path)) return {};
    try {
        return JSON.parse(readFileSync(path, 'utf8')) as SecretFile;
    } catch {
        return {};
    }
}

/**
 * Whether `json` is Landed Desktop's own secrets file: a flat object whose values are all
 * `enc:…` or `plain:…`. The `landed` command's file (`{ version: 1, secrets: {…} }`) is not.
 */
export function isDesktopSecretFile(json: unknown): json is SecretFile {
    if (typeof json !== 'object' || json === null || Array.isArray(json)) return false;
    return Object.values(json).every(
        (value) =>
            typeof value === 'string' && (value.startsWith('enc:') || value.startsWith('plain:')),
    );
}

/**
 * Moves Landed Desktop 0.1.0's `secrets.json` to `desktop-secrets.json`, so the `landed`
 * command's worker secrets file of the same name (on Windows) is free again. Only a file in
 * Landed Desktop's format is moved; when both files exist, the entries only the old one has
 * are kept. Call before `loadSecrets`.
 */
export function migrateSecretsFile(): void {
    const old = oldSecretsFile();
    if (!existsSync(old)) return;
    let json: unknown;
    try {
        json = JSON.parse(readFileSync(old, 'utf8'));
    } catch {
        return; // Not ours to judge: leave it.
    }
    if (!isDesktopSecretFile(json)) return; // The `landed` command's file: never touched.
    try {
        if (existsSync(secretsFile())) {
            const merged = { ...json, ...readSecretFile() };
            writeAtomically(secretsFile(), `${JSON.stringify(merged, null, 4)}\n`);
            rmSync(old, { force: true });
        } else {
            renameSync(old, secretsFile());
        }
        log(`Moved Landed Desktop's secrets from ${old} to ${secretsFile()}.`);
    } catch (error) {
        log(`Could not move ${old}: ${error instanceof Error ? error.message : String(error)}`);
    }
}

async function encrypt(value: string, available: boolean): Promise<string> {
    if (available) return `enc:${(await safeStorage.encryptStringAsync(value)).toString('base64')}`;
    return `plain:${Buffer.from(value, 'utf8').toString('base64')}`;
}

/** Reads and decrypts every stored secret; call once the app is ready. */
export async function loadSecrets(): Promise<void> {
    const available = await safeStorage.isAsyncEncryptionAvailable();
    const backend = process.platform === 'linux' ? safeStorage.getSelectedStorageBackend() : 'os';
    if (!available || backend === 'basic_text') {
        log(
            'The operating system offers no secret storage here: secrets are only obfuscated on disk.',
        );
    }
    migrateSecretsFile();
    let reEncrypt = false;
    for (const [key, stored] of Object.entries(readSecretFile())) {
        try {
            if (stored.startsWith('enc:')) {
                const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(
                    Buffer.from(stored.slice(4), 'base64'),
                );
                cache.set(key, result);
                reEncrypt ||= shouldReEncrypt;
            } else if (stored.startsWith('plain:')) {
                cache.set(key, Buffer.from(stored.slice(6), 'base64').toString('utf8'));
                reEncrypt ||= available;
            }
            maskSecret(cache.get(key));
        } catch {
            log(`A stored secret (${key}) could not be read.`);
        }
    }
    if (reEncrypt) await persistSecrets();
}

/** Writes every secret, encrypted, one write after another. */
function persistSecrets(): Promise<void> {
    writing = writing.then(async () => {
        const available = await safeStorage.isAsyncEncryptionAvailable();
        const out: SecretFile = {};
        for (const [key, value] of cache) out[key] = await encrypt(value, available);
        writeAtomically(secretsFile(), `${JSON.stringify(out, null, 4)}\n`);
    });
    return writing;
}

/** The secret stored under `key`; it is masked in every log from now on. */
export function secret(key: string): string | null {
    const value = cache.get(key) ?? null;
    maskSecret(value);
    return value;
}

export function setSecret(key: string, value: string): Promise<void> {
    maskSecret(value);
    cache.set(key, value);
    return persistSecrets();
}

export function deleteSecret(key: string): Promise<void> {
    cache.delete(key);
    return persistSecrets();
}

/** The secret under `key`, made (random, 32 bytes, base64url) and stored the first time. */
export function persistentSecret(key: string): string {
    const existing = secret(key);
    if (existing !== null) return existing;
    const made = randomBytes(32).toString('base64url');
    void setSecret(key, made);
    return made;
}

export const SecretKey = {
    DatabasePassword: 'databasePassword',
    PageFrameKey: 'pageFrameKey',
    worker: (name: string) => `worker:${name}`,
} as const;
