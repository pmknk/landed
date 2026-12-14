import { app } from 'electron';
import { execFile } from 'node:child_process';
import { accessSync, constants, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { log } from './log.js';
import { settings } from './store.js';
import { userDataDir } from './paths.js';

// The runtime Landed Desktop runs its API, migrations and workers on: a bundled Node 26
// (`runtime/node`, fetched and verified at package time by scripts/fetch-node.mjs) and the
// built API, CLI and web app with their production node_modules (scripts/prepare-runtime.mjs).
// Packaged, it is in the app's resources; in development, next to the built app in
// dist/apps/desktop/runtime, where a missing bundled Node falls back to `node` on PATH.

const isWindows = process.platform === 'win32';

export function runtimeDir(): string {
    return app.isPackaged
        ? join(process.resourcesPath, 'runtime')
        : resolve(app.getAppPath(), '..', 'runtime');
}

const bundledNodeDir = () => join(runtimeDir(), 'node');

/** The folder with `node` (and `npm`, `npx`) in it, when the bundled Node is there. */
function bundledBinDir(): string | null {
    const dir = isWindows ? bundledNodeDir() : join(bundledNodeDir(), 'bin');
    return existsSync(join(dir, isWindows ? 'node.exe' : 'node')) ? dir : null;
}

/** The Node binary the API, migrations and workers run on. */
export function nodeBinary(): string {
    const bin = bundledBinDir();
    if (bin !== null) return join(bin, isWindows ? 'node.exe' : 'node');
    return process.env['LANDED_DESKTOP_NODE']?.trim() || (isWindows ? 'node.exe' : 'node');
}

/** Whether Node is the bundled one (not a development fallback). */
export const nodeIsBundled = (): boolean => bundledBinDir() !== null;

/** npm's CLI script of the bundled Node; null without it. */
export function npmCli(): string | null {
    const cli = isWindows
        ? join(bundledNodeDir(), 'node_modules', 'npm', 'bin', 'npm-cli.js')
        : join(bundledNodeDir(), 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js');
    return existsSync(cli) ? cli : null;
}

/** Where "Install Claude Code" installs global npm packages: `<userData>/tools`. */
export const toolsPrefix = (): string => join(userDataDir(), 'tools');
const toolsBin = () => (isWindows ? toolsPrefix() : join(toolsPrefix(), 'bin'));

export const apiMain = (): string => join(runtimeDir(), 'api', 'main.js');
export const cliMain = (): string => join(runtimeDir(), 'cli', 'main.js');
export const webDir = (): string => join(runtimeDir(), 'web');
export const migrateScript = (): string => join(runtimeDir(), 'tools', 'db-migrate.mjs');

/** The PATH of the person's login shell (macOS and Linux apps started from the dock lack it). */
let shellPath: string | null = null;

/**
 * Reads the login shell's PATH once (3 s at most), so `claude`, `git` and `gh` installed by
 * Homebrew, npm or the Claude installer are found as in a terminal. `LANDED_DESKTOP_INHERIT_PATH=1`
 * keeps the app's own PATH.
 */
export async function loadShellPath(): Promise<void> {
    if (isWindows || process.env['LANDED_DESKTOP_INHERIT_PATH'] === '1') return;
    const shell = process.env['SHELL'] || '/bin/sh';
    const marker = '__LANDED_PATH__';
    shellPath = await new Promise<string | null>((done) => {
        execFile(
            shell,
            ['-ilc', `printf '${marker}%s${marker}' "$PATH"`],
            {
                timeout: 3_000,
                encoding: 'utf8',
                env: { ...process.env, DISABLE_AUTO_UPDATE: 'true' },
            },
            (error, stdout) => {
                const match = typeof stdout === 'string' ? stdout.split(marker)[1] : undefined;
                done(error === null && match ? match : null);
            },
        );
    });
    if (shellPath === null) log('Could not read the login shell PATH; using the app PATH.');
}

/** Extra places tools are often installed that a PATH may lack. */
function commonDirs(): string[] {
    if (isWindows) return [];
    const home = homedir();
    return [
        join(home, '.local', 'bin'),
        join(home, '.claude', 'local'),
        '/opt/homebrew/bin',
        '/usr/local/bin',
        '/usr/bin',
        '/bin',
    ];
}

/**
 * The PATH children run with: the bundled Node, the tools Landed installed, a `claude` the
 * person picked, then the login shell's PATH (or the app's), then common folders.
 */
export function childPath(): string {
    const parts: string[] = [];
    const bin = bundledBinDir();
    if (bin !== null) parts.push(bin);
    parts.push(toolsBin());
    const claude = settings().claudePath;
    if (claude !== null) parts.push(dirname(claude));
    const base = shellPath ?? process.env['PATH'] ?? '';
    parts.push(...base.split(delimiter));
    if (process.env['LANDED_DESKTOP_INHERIT_PATH'] !== '1') parts.push(...commonDirs());
    return [...new Set(parts.filter((part) => part !== ''))].join(delimiter);
}

/** The environment of every child the app starts: the app's, with `childPath()`. */
export function childEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env, ...extra };
    // Electron's own variables must not leak into Node children.
    delete env['ELECTRON_RUN_AS_NODE'];
    delete env['ELECTRON_NO_ATTACH_CONSOLE'];
    delete env['NODE_OPTIONS'];
    const key = isWindows
        ? (Object.keys(env).find((name) => name.toLowerCase() === 'path') ?? 'Path')
        : 'PATH';
    env[key] = childPath();
    return env;
}

/** Finds `command` on the children's PATH, like `command -v`; null when it is not there. */
export function findOnPath(command: string): string | null {
    const extensions = isWindows
        ? (process.env['PATHEXT'] ?? '.EXE;.CMD;.BAT;.COM')
              .split(';')
              .map((ext) => ext.toLowerCase())
        : [''];
    for (const dir of childPath().split(delimiter)) {
        for (const ext of extensions) {
            const candidate = join(dir, command + ext);
            try {
                accessSync(candidate, isWindows ? constants.F_OK : constants.X_OK);
                return candidate;
            } catch {
                // Not here.
            }
        }
    }
    return null;
}
