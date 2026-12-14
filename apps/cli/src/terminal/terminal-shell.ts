import { posix, win32 } from 'node:path';

// Which shell a terminal runs and how a program is started in a pty, per platform. Pure: the
// platform, the environment and the file test are given, so the Windows rules can be checked
// anywhere. On Windows there is no `SHELL` and no login shell: PowerShell 7 (`pwsh.exe`) when it
// is on PATH, else Windows PowerShell, else `cmd.exe` (`COMSPEC`). node-pty on Windows (ConPTY)
// only finds a relative program through PATH with its exact name, so every program is given
// with its full path; a `.cmd`/`.bat` shim (`claude.cmd` from npm) is started through
// `cmd.exe /d /c`, as CreateProcess cannot run it directly. (No `/s`: node-pty quotes only the
// path when it has spaces, and cmd keeps exactly two quotes around an executable's name; the
// arguments Landed adds are plain words: `--resume` and a session id.)

type Env = Readonly<Record<string, string | undefined>>;

export interface ShellLookup {
    readonly platform: NodeJS.Platform;
    readonly env: Env;
    /** Whether a regular file is there. */
    readonly isFile: (path: string) => boolean;
    /** The account's login shell (`os.userInfo().shell`), when there is one. */
    readonly accountShell?: string | null;
}

/** What a pty runs: a program (full path) and its arguments, and the label the web app shows. */
export interface PtyProgram {
    readonly file: string;
    readonly args: readonly string[];
    readonly label: string;
}

/** An environment variable by its name in any case on Windows (`Path`, `ComSpec`…). */
export function envValue(env: Env, name: string, platform: NodeJS.Platform): string | undefined {
    if (platform !== 'win32') return env[name];
    const key = Object.keys(env).find((one) => one.toUpperCase() === name.toUpperCase());
    return key === undefined ? undefined : env[key];
}

/** The full path of `name` (with any of `extensions`) in a PATH folder; null when absent. */
export function findOnPath(
    name: string,
    lookup: ShellLookup,
    extensions: readonly string[] = [''],
): string | null {
    const windows = lookup.platform === 'win32';
    const path = windows ? win32 : posix;
    const folders = (envValue(lookup.env, 'PATH', lookup.platform) ?? '')
        .split(windows ? ';' : ':')
        .map((one) => one.trim().replace(/^"(.*)"$/, '$1'))
        .filter((one) => one !== '');
    for (const folder of folders) {
        for (const extension of extensions) {
            const candidate = path.join(folder, `${name}${extension}`);
            if (lookup.isFile(candidate)) return candidate;
        }
    }
    return null;
}

/** The extensions Windows tries for a bare command (PATHEXT), lower case. */
export function windowsExtensions(env: Env): string[] {
    return (envValue(env, 'PATHEXT', 'win32') ?? '.COM;.EXE;.BAT;.CMD')
        .split(';')
        .map((one) => one.trim().toLowerCase())
        .filter((one) => one !== '');
}

/** `cmd.exe`: `COMSPEC`, else `%SystemRoot%\System32\cmd.exe`. */
function commandPrompt(lookup: ShellLookup): string {
    const comspec = envValue(lookup.env, 'COMSPEC', 'win32')?.trim();
    if (comspec) return comspec;
    const root = envValue(lookup.env, 'SystemRoot', 'win32')?.trim() || 'C:\\Windows';
    return win32.join(root, 'System32', 'cmd.exe');
}

/** The shell a "Terminal" start runs on this machine. */
export function shellProgram(lookup: ShellLookup): PtyProgram {
    if (lookup.platform === 'win32') {
        const pwsh = findOnPath('pwsh', lookup, ['.exe']);
        if (pwsh !== null) return { file: pwsh, args: ['-NoLogo'], label: 'pwsh' };
        const root = envValue(lookup.env, 'SystemRoot', 'win32')?.trim() || 'C:\\Windows';
        const builtIn = win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
        const powershell = lookup.isFile(builtIn)
            ? builtIn
            : findOnPath('powershell', lookup, ['.exe']);
        if (powershell !== null) {
            return { file: powershell, args: ['-NoLogo'], label: 'powershell' };
        }
        return { file: commandPrompt(lookup), args: [], label: 'cmd' };
    }
    const shell = lookup.accountShell?.trim() || lookup.env['SHELL']?.trim() || '/bin/sh';
    return { file: shell, args: ['-l'], label: posix.basename(shell) };
}

/** Where `command` (e.g. `claude`) is on PATH; on Windows with its PATHEXT extension. */
export function findCommand(command: string, lookup: ShellLookup): string | null {
    return lookup.platform === 'win32'
        ? findOnPath(command, lookup, windowsExtensions(lookup.env))
        : findOnPath(command, lookup);
}

/**
 * How a pty starts `file` with `args`: as it is, except a Windows `.cmd`/`.bat` shim, which runs
 * through `cmd.exe /d /c`. The label stays what the person asked for.
 */
export function ptyLaunch(
    file: string,
    args: readonly string[],
    label: string,
    lookup: ShellLookup,
): PtyProgram {
    if (lookup.platform === 'win32' && /\.(cmd|bat)$/i.test(file)) {
        return { file: commandPrompt(lookup), args: ['/d', '/c', file, ...args], label };
    }
    return { file, args, label };
}
