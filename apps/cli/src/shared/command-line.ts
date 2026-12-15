import { readFileSync, statSync } from 'node:fs';
import { win32 } from 'node:path';
import { envValue, resolveCommand } from '../mcp/command-path';

// How a job's child is started without a shell, and whether its command line fits the system.
//
// Windows has no argv: a child gets ONE command line, made by Node (libuv) from the arguments,
// each quoted the way the C runtime splits them again, and CreateProcess refuses a line longer
// than 32,767 UTF-16 characters (ENAMETOOLONG from Node). A `.cmd`/`.bat` file (npm's
// `claude.cmd` shim) cannot be started by CreateProcess at all: it runs through `cmd.exe`, whose
// own limit is 8,191 characters and which cannot carry a line break in an argument. So:
//
// - a program found on PATH as `.exe`/`.com` starts directly, as before;
// - an npm shim (`.cmd` with `"%dp0%\…\cli.js" %*`) starts its real entry instead: `node.exe`
//   (beside the shim, else on PATH, else this worker's own Node) with the script, or the `.exe`
//   it points at, so the 32,767 limit applies and cmd.exe is never in between;
// - any other `.cmd`/`.bat` goes through `cmd.exe /d /s /c "…"` with each argument escaped for
//   cmd (as cross-spawn does), within cmd's 8,191 characters.
//
// Elsewhere one argument may hold 128 KiB on Linux (MAX_ARG_STRLEN) and the arguments and the
// environment together ARG_MAX (2 MiB on Linux, 1 MiB on macOS). `checkCommandLine` measures
// the line as the system will see it and names the argument that is too long, so a run fails
// with a sentence instead of a bare ENAMETOOLONG/E2BIG — but long text (prompts, system prompts,
// long tool lists) is meant to go on stdin or in a file and never come near these limits.

/** CreateProcess: the longest command line, in UTF-16 characters, with its terminating NUL. */
export const WINDOWS_COMMAND_LINE_MAX = 32_767;
/** cmd.exe: the longest command it runs, in characters. */
export const CMD_COMMAND_MAX = 8_191;
/** Linux: the longest single argument, in bytes, with its NUL (MAX_ARG_STRLEN). */
export const LINUX_ARGUMENT_MAX_BYTES = 131_072;
/** The arguments and the environment together (ARG_MAX): macOS 1 MiB, Linux at least 2 MiB. */
const POSIX_ARGS_AND_ENV_MAX_BYTES: Readonly<Partial<Record<NodeJS.Platform, number>>> = {
    darwin: 1_048_576,
    linux: 2_097_152,
};
/** The smallest ARG_MAX a POSIX system must have, for any other platform. */
const POSIX_ARGS_AND_ENV_DEFAULT = 262_144;

/** How a child is started: the file, its arguments, and whether they are passed verbatim. */
export interface ChildLaunch {
    readonly file: string;
    readonly args: readonly string[];
    /** Windows: the arguments are one ready command (cmd.exe's), not quoted again by Node. */
    readonly verbatim: boolean;
    /** Windows: it runs through cmd.exe (an 8,191-character limit; no line breaks). */
    readonly viaCmd: boolean;
}

/**
 * One argument as Node (libuv `quote_cmd_arg`) writes it into a Windows command line, so the
 * child's C runtime splits it back unchanged: as it is with no space, tab or quote; else in
 * double quotes, with each quote escaped and the backslashes before a quote or the end doubled.
 */
export function windowsQuote(arg: string): string {
    if (arg === '') return '""';
    if (!/[ \t"]/.test(arg)) return arg;
    if (!/["\\]/.test(arg)) return `"${arg}"`;
    let out = '"';
    let slashes = 0;
    for (const char of arg) {
        if (char === '\\') {
            slashes += 1;
            continue;
        }
        if (char === '"') out += `${'\\'.repeat(slashes * 2 + 1)}"`;
        else out += `${'\\'.repeat(slashes)}${char}`;
        slashes = 0;
    }
    return `${out}${'\\'.repeat(slashes * 2)}"`;
}

/** cmd.exe's special characters, each escaped with `^` (cross-spawn's set). */
const CMD_META = /([()\][%!^"`<>&|;, *?])/g;

/**
 * One argument for `cmd.exe /d /s /c "…"`: quoted as a C runtime reads it, then every cmd
 * special character escaped — twice for a batch file, which reads its `%*` once more.
 */
export function cmdQuote(arg: string, batch: boolean): string {
    const quoted = `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')}"`.replace(
        CMD_META,
        '^$1',
    );
    return batch ? quoted.replace(CMD_META, '^$1') : quoted;
}

/**
 * The script or program an npm `.cmd` shim runs: the last `"%dp0%\…"` (or `%~dp0`) path in
 * it that ends in `.js`, `.cjs`, `.mjs` or `.exe` and is not `node.exe`; null for any other
 * batch file.
 */
export function npmShimTarget(text: string, shimPath: string): string | null {
    const found = [...text.matchAll(/"%~?dp0%?\\?([^"%]+?\.(?:js|cjs|mjs|exe))"/gi)]
        .map((match) => match[1] ?? '')
        .filter((path) => path !== '' && win32.basename(path).toLowerCase() !== 'node.exe');
    const last = found.at(-1);
    return last === undefined ? null : win32.join(win32.dirname(shimPath), last);
}

const isFile = (path: string): boolean => {
    try {
        return statSync(path).isFile();
    } catch {
        return false;
    }
};

/** PATH lookup with only some extensions (Windows), or null. */
function findWith(
    command: string,
    extensions: string,
    env: NodeJS.ProcessEnv,
    cwd: string,
): string | null {
    const keys = Object.keys(env).filter((key) => key.toUpperCase() === 'PATHEXT');
    const lookupEnv: Record<string, string | undefined> = { ...env };
    for (const key of keys) delete lookupEnv[key];
    lookupEnv['PATHEXT'] = extensions;
    return resolveCommand(command, { platform: 'win32', env: lookupEnv, cwd, isFile });
}

/**
 * How `command args` starts on Windows without a shell (see the top of this file). Anything not
 * found is started as it is, so Node reports ENOENT as before.
 */
export function windowsLaunch(
    command: string,
    args: readonly string[],
    env: NodeJS.ProcessEnv,
    cwd: string,
): ChildLaunch {
    const direct: ChildLaunch = { file: command, args, verbatim: false, viaCmd: false };
    // An `.exe` or `.com` (what CreateProcess finds by itself) wins, as it always did.
    if (/\.(exe|com)$/i.test(command) || findWith(command, '.COM;.EXE', env, cwd) !== null) {
        return direct;
    }
    const batch = /\.(cmd|bat)$/i.test(command)
        ? resolveCommand(command, { platform: 'win32', env, cwd, isFile })
        : findWith(command, '.BAT;.CMD', env, cwd);
    if (batch === null) return direct;
    let text = '';
    try {
        text = readFileSync(batch, 'utf8');
    } catch {
        // Unreadable: through cmd.exe below.
    }
    const target = npmShimTarget(text, batch);
    if (target !== null && isFile(target)) {
        if (/\.exe$/i.test(target)) return { ...direct, file: target };
        const beside = win32.join(win32.dirname(batch), 'node.exe');
        const node = isFile(beside)
            ? beside
            : (findWith('node', '.EXE', env, cwd) ?? process.execPath);
        return { file: node, args: [target, ...args], verbatim: false, viaCmd: false };
    }
    const comspec = envValue(env, 'COMSPEC', 'win32')?.trim() || 'cmd.exe';
    const line = [batch.replace(CMD_META, '^$1'), ...args.map((arg) => cmdQuote(arg, true))].join(
        ' ',
    );
    return { file: comspec, args: ['/d', '/s', '/c', `"${line}"`], verbatim: true, viaCmd: true };
}

/** How long the Windows command line of a launch is, in characters, with its NUL. */
export function windowsCommandLineLength(launch: ChildLaunch): number {
    const parts = [launch.file, ...launch.args];
    const quoted = launch.verbatim
        ? [windowsQuote(launch.file), ...launch.args]
        : parts.map(windowsQuote);
    return quoted.reduce((sum, part) => sum + part.length, 0) + quoted.length - 1 + 1;
}

/** An argument as an error names it: `the value of --json-schema`, `--foo`, `argument 2`. */
function argumentName(args: readonly string[], index: number): string {
    const arg = args[index] ?? '';
    const before = index > 0 ? args[index - 1] : undefined;
    // `-p` takes no value: what follows it is the prompt.
    if (before === '-p' || before === '--print') return 'the prompt';
    if (before !== undefined && before.startsWith('-') && !arg.startsWith('-')) {
        return `the value of ${before}`;
    }
    if (arg.startsWith('-') && arg.length <= 60) return arg;
    return `argument ${index + 1} ("${arg.slice(0, 30).replace(/\s+/g, ' ')}${arg.length > 30 ? '…' : ''}")`;
}

/** The longest of the arguments, by `size`. */
function longest(args: readonly string[], size: (arg: string) => number) {
    let index = 0;
    for (const [at, arg] of args.entries()) {
        if (size(arg) > size(args[index] ?? '')) index = at;
    }
    return { name: argumentName(args, index), size: size(args[index] ?? '') };
}

const count = (n: number): string => n.toLocaleString('en-US');

/** A command line that does not fit: an error with ENAMETOOLONG and a sentence that says why. */
export class CommandLineTooLongError extends Error {
    override readonly name = 'CommandLineTooLongError';
    readonly code = 'ENAMETOOLONG';
}

/**
 * Whether `command args` (as `launch` starts it) fits this system's command line, with `env`;
 * an error that names the longest argument when it does not, else null.
 */
export function checkCommandLine(
    command: string,
    args: readonly string[],
    launch: ChildLaunch,
    env: NodeJS.ProcessEnv,
    platform: NodeJS.Platform = process.platform,
): CommandLineTooLongError | null {
    const program = command.split(/[\\/]/).at(-1) ?? command;
    if (platform === 'win32') {
        if (launch.viaCmd) {
            const broken = args.findIndex((arg) => /[\r\n]/.test(arg));
            if (broken >= 0) {
                return new CommandLineTooLongError(
                    `${program} runs through cmd.exe on this machine, which cannot pass ${argumentName(args, broken)}: it has a line break. Install ${program} as an .exe, or as an npm package with a plain shim.`,
                );
            }
            const length = (launch.args[3] ?? '').length;
            if (length > CMD_COMMAND_MAX) {
                const worst = longest(args, (arg) => cmdQuote(arg, true).length);
                return new CommandLineTooLongError(
                    `The command line of ${program} is too long for cmd.exe: ${count(length)} characters, the limit is ${count(CMD_COMMAND_MAX)}. The longest part is ${worst.name} (${count(worst.size)} characters).`,
                );
            }
        }
        const length = windowsCommandLineLength(launch);
        if (length > WINDOWS_COMMAND_LINE_MAX) {
            const worst = longest(args, (arg) => windowsQuote(arg).length);
            return new CommandLineTooLongError(
                `The command line of ${program} is too long for Windows: ${count(length)} characters, the limit is ${count(WINDOWS_COMMAND_LINE_MAX)}. The longest part is ${worst.name} (${count(worst.size)} characters).`,
            );
        }
        return null;
    }
    const bytes = (arg: string) => Buffer.byteLength(arg) + 1;
    if (platform === 'linux') {
        const worst = longest(args, bytes);
        if (worst.size > LINUX_ARGUMENT_MAX_BYTES) {
            return new CommandLineTooLongError(
                `An argument of ${program} is too long: ${worst.name} has ${count(worst.size)} bytes, the limit for one argument is ${count(LINUX_ARGUMENT_MAX_BYTES)}.`,
            );
        }
    }
    const envBytes = Object.entries(env).reduce(
        (sum, [key, value]) => sum + (value === undefined ? 0 : bytes(`${key}=${value}`)),
        0,
    );
    const total = [launch.file, ...launch.args].reduce((sum, arg) => sum + bytes(arg), envBytes);
    const max = POSIX_ARGS_AND_ENV_MAX_BYTES[platform] ?? POSIX_ARGS_AND_ENV_DEFAULT;
    if (total > max) {
        const worst = longest(args, bytes);
        return new CommandLineTooLongError(
            `The command line of ${program} is too long: ${count(total)} bytes with the environment, the limit is ${count(max)}. The longest part is ${worst.name} (${count(worst.size)} bytes).`,
        );
    }
    return null;
}
