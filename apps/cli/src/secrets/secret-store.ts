import { randomBytes } from 'node:crypto';
import { chmod, mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';

// The worker's secrets: values HTTP blocks put in their headers. They live only on this
// machine, in `<config dir>/landed/secrets.json`, readable by its owner alone (0600) and
// replaced atomically. Landed only ever knows their names; no value is ever sent or printed.

const SecretFile = z.object({
    version: z.literal(1),
    secrets: z.record(z.string(), z.string()),
});
type SecretFile = z.infer<typeof SecretFile>;

type Env = Readonly<Record<string, string | undefined>>;

/** The secrets file: `$XDG_CONFIG_HOME/landed`, `%APPDATA%\landed` or `~/.config/landed`. */
export function secretFilePath(env: Env = process.env): string {
    const base =
        env['XDG_CONFIG_HOME']?.trim() ||
        (process.platform === 'win32' ? env['APPDATA']?.trim() : undefined) ||
        join(homedir(), '.config');
    return join(base, 'landed', 'secrets.json');
}

/** The secrets of this worker, read from and written to its secrets file. */
export class SecretStore {
    constructor(readonly path: string = secretFilePath()) {}

    /** Every secret, by name; none when the file does not exist yet. */
    async all(): Promise<Record<string, string>> {
        return (await this.read()).secrets;
    }

    /** A secret's value, or undefined when it is not set. */
    async get(name: string): Promise<string | undefined> {
        return (await this.all())[name];
    }

    /** The names of the secrets that are set, sorted. */
    async names(): Promise<string[]> {
        return Object.keys(await this.all()).sort();
    }

    async set(name: string, value: string): Promise<void> {
        const file = await this.read();
        await this.write({ ...file, secrets: { ...file.secrets, [name]: value } });
    }

    /** Removes a secret; false when it was not set. */
    async unset(name: string): Promise<boolean> {
        const file = await this.read();
        if (!(name in file.secrets)) return false;
        const secrets = { ...file.secrets };
        delete secrets[name];
        await this.write({ ...file, secrets });
        return true;
    }

    /** Whether the file can be read by others than its owner (POSIX only). */
    async readableByOthers(): Promise<boolean> {
        if (process.platform === 'win32') return false;
        try {
            return ((await stat(this.path)).mode & 0o077) !== 0;
        } catch {
            return false;
        }
    }

    private async read(): Promise<SecretFile> {
        let text: string;
        try {
            text = await readFile(this.path, 'utf8');
        } catch (error) {
            if (isMissing(error)) return { version: 1, secrets: {} };
            throw error;
        }
        let json: unknown;
        try {
            json = JSON.parse(text);
        } catch {
            throw new SecretFileError(
                this.path,
                'is not valid JSON',
                'Move it away and set the secrets again with `landed secret set`.',
            );
        }
        const file = SecretFile.safeParse(json);
        if (!file.success) {
            throw looksLikeDesktopFile(json)
                ? new SecretFileError(
                      this.path,
                      "holds Landed Desktop's own secrets (Landed Desktop 0.1.0 on Windows saved them under this name)",
                      "Update Landed Desktop and open it once: it moves its secrets to desktop-secrets.json. Do not delete the file: it holds Landed Desktop's database password.",
                  )
                : new SecretFileError(
                      this.path,
                      'is not a Landed worker secrets file',
                      'Move it away and set the secrets again with `landed secret set`.',
                  );
        }
        return file.data;
    }

    /** Writes a new file next to the old one, readable by its owner only, then swaps it in. */
    private async write(file: SecretFile): Promise<void> {
        const folder = dirname(this.path);
        await mkdir(folder, { recursive: true, mode: 0o700 });
        const temporary = join(folder, `.secrets-${randomBytes(6).toString('hex')}.tmp`);
        const handle = await open(temporary, 'wx', 0o600);
        try {
            await handle.writeFile(`${JSON.stringify(file, null, 4)}\n`, 'utf8');
            await handle.sync();
        } catch (error) {
            await handle.close();
            await rm(temporary, { force: true });
            throw error;
        }
        await handle.close();
        try {
            await chmod(temporary, 0o600);
            await rename(temporary, this.path);
        } catch (error) {
            await rm(temporary, { force: true });
            throw error;
        }
    }
}

/** The secrets file exists but cannot be used; the message says where and why. */
export class SecretFileError extends Error {
    constructor(
        readonly path: string,
        reason: string,
        fix: string,
    ) {
        super(
            `The worker keeps its secrets in ${path}, but that file ${reason}. ` +
                `Until it is fixed the worker runs without secrets and \`landed secret set\` cannot save any. ${fix}`,
        );
        this.name = 'SecretFileError';
    }
}

/** Landed Desktop 0.1.0's file: a flat object of `enc:…`/`plain:…` values. */
function looksLikeDesktopFile(json: unknown): boolean {
    if (typeof json !== 'object' || json === null || Array.isArray(json)) return false;
    const values = Object.values(json);
    return (
        values.length > 0 &&
        values.every(
            (value) =>
                typeof value === 'string' &&
                (value.startsWith('enc:') || value.startsWith('plain:')),
        )
    );
}

const isMissing = (error: unknown): boolean =>
    error instanceof Error && 'code' in error && error.code === 'ENOENT';
