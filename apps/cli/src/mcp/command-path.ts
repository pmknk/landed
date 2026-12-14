import { posix, win32 } from 'node:path';

// Where a stdio MCP server's command is, found as the system would run it — without a shell.
// On Windows `npx`, `uvx` and many Node tools are `.cmd`/`.bat` shims found through PATHEXT
// (`npx` → `C:\Program Files\nodejs\npx.cmd`); the MCP SDK starts them with cross-spawn, which
// wraps such shims in `cmd.exe /d /s /c` itself. This only answers "is it there?", so a
// missing command is reported as such and a shim is never taken for a missing one. Pure: the
// platform, the environment and the file test are given, so it can be checked anywhere.

export interface CommandLookup {
    readonly platform: NodeJS.Platform;
    readonly env: Readonly<Record<string, string | undefined>>;
    /** The folder a relative command (`./bin/server`) is relative to. */
    readonly cwd: string;
    /** Whether a regular file is there. */
    readonly isFile: (path: string) => boolean;
}

/** An environment variable, by its name in any case (Windows has `Path`, `PATHEXT`…). */
export function envValue(
    env: Readonly<Record<string, string | undefined>>,
    name: string,
    platform: NodeJS.Platform,
): string | undefined {
    if (platform !== 'win32') return env[name];
    const key = Object.keys(env).find((one) => one.toUpperCase() === name.toUpperCase());
    return key === undefined ? undefined : env[key];
}

/**
 * The file a command runs, or null when it is not found: a path (absolute or with a folder) as
 * it is, else each PATH folder in order; on Windows with each PATHEXT extension too (a command
 * that already ends in one of them is tried as it is first).
 */
export function resolveCommand(command: string, lookup: CommandLookup): string | null {
    const windows = lookup.platform === 'win32';
    const path = windows ? win32 : posix;
    const trimmed = command.trim();
    if (trimmed === '') return null;
    const extensions = windows
        ? (envValue(lookup.env, 'PATHEXT', 'win32') ?? '.COM;.EXE;.BAT;.CMD')
              .split(';')
              .map((one) => one.trim())
              .filter((one) => one !== '')
        : [];
    const hasExtension =
        windows && extensions.some((one) => trimmed.toLowerCase().endsWith(one.toLowerCase()));
    const candidates = (base: string): string[] =>
        !windows
            ? [base]
            : [...(hasExtension ? [base] : []), ...extensions.map((one) => `${base}${one}`)];
    const hasFolder = windows
        ? /[\\/]/.test(trimmed) || /^[A-Za-z]:/.test(trimmed)
        : trimmed.includes('/');
    if (hasFolder) {
        const base = path.resolve(lookup.cwd, trimmed);
        return candidates(base).find((one) => lookup.isFile(one)) ?? null;
    }
    const folders = (envValue(lookup.env, 'PATH', lookup.platform) ?? '')
        .split(windows ? ';' : ':')
        .map((one) => one.trim().replace(/^"(.*)"$/, '$1'))
        .filter((one) => one !== '');
    for (const folder of folders) {
        const found = candidates(path.join(folder, trimmed)).find((one) => lookup.isFile(one));
        if (found !== undefined) return found;
    }
    return null;
}

/** Whether two folders are the same (Windows: either slash, any letter case). */
export function sameFolder(a: string, b: string, platform: NodeJS.Platform): boolean {
    const path = platform === 'win32' ? win32 : posix;
    const norm = (one: string) => {
        const out = path.resolve(one).replace(/[\\/]+$/, '');
        return platform === 'win32' ? out.toLowerCase() : out;
    };
    return norm(a) === norm(b);
}
