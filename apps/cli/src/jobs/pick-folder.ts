import { execFile } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
    PICK_FOLDER_TIMEOUT_SECONDS,
    TEST_RUN_DONE_OUTPUT,
    type FolderPick,
    type PickedFolder,
} from '@landed/contracts';
import { childEnv, runChild, type ChildExit } from '../shared/child-process';
import type { JobContext, JobOutcome } from './job-context';

// "Choose folder": the worker shows its own machine's folder dialog, where the repositories
// are — `osascript` on macOS, `zenity` (else `kdialog`) on Linux, PowerShell's
// FolderBrowserDialog on Windows — each started with an argument array, never a shell. Then it
// looks at the folder picked: its path, whether it is a Git repository (or inside one: its
// root is offered), and the main branch to start tickets from.

const PROMPT = 'Choose a repository folder for Landed';
const TIMEOUT_MS = PICK_FOLDER_TIMEOUT_SECONDS * 1000;

const exec = promisify(execFile);

/** How the dialog ended, before the folder is looked at. */
type DialogEnd =
    | { readonly outcome: 'picked'; readonly path: string }
    | { readonly outcome: 'cancelled' | 'noDisplay' | 'timedOut' }
    | { readonly outcome: 'failed'; readonly error: string };

/** One dialog program and its arguments. */
interface DialogCommand {
    readonly command: string;
    readonly args: readonly string[];
}

/** The dialog programs to try on this platform, in order; empty when there is no display. */
export function dialogCommands(
    platform: NodeJS.Platform,
    env: NodeJS.ProcessEnv,
    home: string,
): DialogCommand[] {
    if (platform === 'darwin') {
        return [
            {
                command: 'osascript',
                args: ['-e', `POSIX path of (choose folder with prompt "${PROMPT}")`],
            },
        ];
    }
    if (platform === 'win32') {
        // The path comes back in UTF-8 (a user folder like C:\Users\Иван survives), and the
        // dialog gets a top-most owner, else Windows may open it behind the other windows.
        const script = [
            '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
            'Add-Type -AssemblyName System.Windows.Forms',
            '$owner = New-Object System.Windows.Forms.Form',
            '$owner.TopMost = $true',
            '$owner.ShowInTaskbar = $false',
            '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
            `$dialog.Description = '${PROMPT}'`,
            '$dialog.ShowNewFolderButton = $false',
            '$result = $dialog.ShowDialog($owner)',
            '$owner.Dispose()',
            "if ($result -eq 'OK') { $dialog.SelectedPath }",
        ].join('; ');
        return [
            {
                command: 'powershell.exe',
                args: ['-NoProfile', '-STA', '-WindowStyle', 'Hidden', '-Command', script],
            },
        ];
    }
    const display = (env['DISPLAY'] ?? '').trim() !== '' || (env['WAYLAND_DISPLAY'] ?? '') !== '';
    if (!display) return [];
    return [
        {
            command: 'zenity',
            args: ['--file-selection', '--directory', `--title=${PROMPT}`, `--filename=${home}/`],
        },
        { command: 'kdialog', args: ['--getexistingdirectory', home, '--title', PROMPT] },
    ];
}

/** Reads how one dialog program ended; null when it is not installed (try the next). */
function dialogEnd(
    platform: NodeJS.Platform,
    exit: ChildExit,
    stdout: readonly string[],
    stderr: readonly string[],
): DialogEnd | null {
    if (exit.startError?.code === 'ENOENT') return null;
    if (exit.timedOut) return { outcome: 'timedOut' };
    if (exit.stopped) return { outcome: 'cancelled' };
    if (exit.startError !== null) {
        return {
            outcome: 'failed',
            error: `The folder dialog did not open: ${exit.startError.message}`,
        };
    }
    const picked = stdout.join('\n').trim();
    const said = stderr.join(' ').trim();
    if (exit.code === 0)
        return picked === '' ? { outcome: 'cancelled' } : { outcome: 'picked', path: picked };
    // osascript: -128 is "User canceled".
    if (platform === 'darwin' && /-128\b/.test(said)) return { outcome: 'cancelled' };
    if (/cannot open display|could not connect to display|no display/i.test(said)) {
        return { outcome: 'noDisplay' };
    }
    // zenity and kdialog exit with 1 when the person cancels.
    if (platform !== 'darwin' && exit.code === 1) return { outcome: 'cancelled' };
    return {
        outcome: 'failed',
        error: `The folder dialog did not open${said === '' ? '' : `: ${said.slice(0, 500)}`}`,
    };
}

/** Shows the first dialog program there is, and waits for the person. */
async function showDialog(context: JobContext): Promise<DialogEnd> {
    const commands = dialogCommands(process.platform, process.env, homedir());
    for (const { command, args } of commands) {
        const stdout: string[] = [];
        const stderr: string[] = [];
        context.reporter.log(`Opening the folder dialog with ${command}`);
        const exit = await runChild(command, args, {
            cwd: homedir(),
            env: childEnv(),
            signal: context.signal,
            timeoutMs: TIMEOUT_MS,
            // A hidden start would hide the dialog too (Windows).
            windowsHide: false,
            onStdoutLine: (line) => stdout.push(line),
            onStderrLine: (line) => stderr.push(line),
        });
        const end = dialogEnd(process.platform, exit, stdout, stderr);
        if (end !== null) return end;
        context.reporter.log(`${command} is not installed`);
    }
    return { outcome: 'noDisplay' };
}

/** A path without trailing separators, except a root's own (`/`, `C:\`). */
export function withoutTrailingSeparator(path: string): string {
    const trimmed = path.replace(/[\\/]+$/, '');
    if (trimmed === '') return path.slice(0, 1);
    if (/^[A-Za-z]:$/.test(trimmed)) return `${trimmed}${path.charAt(2) || '\\'}`;
    return trimmed;
}

/** Runs git in `cwd`; null when it fails or is not installed. */
async function gitOut(cwd: string, args: readonly string[]): Promise<string | null> {
    try {
        const { stdout } = await exec('git', [...args], {
            cwd,
            env: childEnv({ GIT_TERMINAL_PROMPT: '0' }),
        });
        return stdout.trim();
    } catch {
        return null;
    }
}

/**
 * The branch tickets of a repository start from: `origin/HEAD`'s branch when set, else `main`
 * or `master` when there, else the current branch; null on a detached HEAD with neither.
 */
export async function mainBranchOf(root: string): Promise<string | null> {
    const remoteHead = await gitOut(root, [
        'symbolic-ref',
        '--quiet',
        '--short',
        'refs/remotes/origin/HEAD',
    ]);
    if (remoteHead !== null && remoteHead.startsWith('origin/')) {
        return remoteHead.slice('origin/'.length);
    }
    for (const branch of ['main', 'master']) {
        const found = await gitOut(root, [
            'show-ref',
            '--verify',
            '--quiet',
            `refs/heads/${branch}`,
        ]);
        if (found !== null) return branch;
    }
    const current = await gitOut(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
    return current === null || current === '' ? null : current;
}

/**
 * The repository's `origin` URL, with any user name or password taken out of an http(s) URL
 * (a token there must never leave this machine); null without an `origin`.
 */
export async function remoteUrlOf(root: string): Promise<string | null> {
    const url = await gitOut(root, ['remote', 'get-url', 'origin']);
    if (url === null || url === '') return null;
    return url.replace(/^(https?:\/\/)[^@/]*@/i, '$1');
}

const sameFolder = async (a: string, b: string): Promise<boolean> => {
    const [left, right] = await Promise.all([
        realpath(a).catch(() => resolve(a)),
        realpath(b).catch(() => resolve(b)),
    ]);
    return left === right;
};

/** What the picked folder is: a repository's root, a folder inside one, or neither. */
export async function inspectFolder(picked: string): Promise<PickedFolder> {
    const path = withoutTrailingSeparator(resolve(picked));
    const top = await gitOut(path, ['rev-parse', '--show-toplevel']);
    const root = top === null || top === '' ? null : withoutTrailingSeparator(resolve(top));
    const gitRepo = root !== null && (await sameFolder(root, path));
    return {
        path,
        name: basename(path),
        gitRepo,
        repoRoot: root !== null && !gitRepo ? root : null,
        mainBranch: root === null ? null : await mainBranchOf(root),
        remoteUrl: root === null ? null : await remoteUrlOf(root),
    };
}

/** "Choose folder": the dialog, then what the folder is. */
export async function runPickFolder(context: JobContext): Promise<JobOutcome> {
    context.reporter.status('Waiting for a folder to be picked');
    const end = await showDialog(context);
    if (end.outcome === 'failed') return { kind: 'fail', failure: { error: end.error } };
    let pick: FolderPick = { outcome: end.outcome, folder: null };
    if (end.outcome === 'picked') {
        const isFolder = await stat(end.path).then(
            (found) => found.isDirectory(),
            () => false,
        );
        if (!isFolder) {
            return { kind: 'fail', failure: { error: `${end.path} is not a folder.` } };
        }
        const folder = await inspectFolder(end.path);
        context.reporter.log(
            `Picked ${folder.path}${folder.gitRepo ? ` (Git, ${folder.mainBranch ?? 'no branch'})` : folder.repoRoot !== null ? ` (inside the repository ${folder.repoRoot})` : ' (not a Git repository)'}`,
        );
        pick = { outcome: 'picked', folder };
    } else {
        context.reporter.log(`No folder picked: ${end.outcome}`);
    }
    return { kind: 'finish', finish: { output: TEST_RUN_DONE_OUTPUT, data: { folderPick: pick } } };
}
