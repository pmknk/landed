import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, realpath, rm, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { TEST_RUN_DONE_OUTPUT, type OpenFolderApp, type WorkerJob } from '@landed/contracts';
import { childEnv } from '../shared/child-process';
import type { JobContext, JobOutcome } from './job-context';
import { git, isLandedBranch, landedHome, ticketDirOf } from './workspace';

// A ticket's folder on this worker, by request of Landed:
//
// `removeWorktree` removes `<landed home>/tickets/<KEY>-<n>/`: each worktree in it with
// `git worktree remove --force` (run in the repository's shared git folder), then
// `git worktree prune`, then the folder itself. The ticket's branch stays, locally and on the
// remote; "Start again" makes the worktrees again from it. The folder is found from the
// ticket's branch, never from a path Landed sends, and it must be inside `<landed home>/tickets`.
// Landed queues it only for a ticket with no job that is not over, and this worker runs one job
// at a time, so no job works in the folder meanwhile.
//
// `openFolder` opens a folder in an app on this machine: VS Code, Cursor, a terminal or the
// file manager. The path must be inside `<landed home>` or one of this worker's repository
// folders; the app is started with an argument array, never through a shell. With
// `LANDED_OPEN_DRY_RUN` set the worker only logs the command it would run.

/** Whether `inner` is `outer` or inside it. */
function isInside(outer: string, inner: string): boolean {
    const path = relative(outer, inner);
    return path === '' || (!path.startsWith('..') && !isAbsolute(path));
}

/** `removeWorktree`: the ticket's folder and its worktrees go; the branch stays. */
export async function runRemoveWorktree(context: JobContext, job: WorkerJob): Promise<JobOutcome> {
    const { reporter } = context;
    const branch = job.branch;
    if (!isLandedBranch(branch) || branch.startsWith('landed/test-')) {
        throw new Error(`${branch} is not a ticket's branch.`);
    }
    const ticketDir = ticketDirOf(branch);
    reporter.status(`Removing ${ticketDir}`);
    const info = await stat(ticketDir).catch(() => null);
    if (info === null) {
        reporter.log(`${ticketDir} is not on this machine any more; nothing to remove.`);
        return done({ removed: [], ticketDir });
    }
    if (!info.isDirectory()) throw new Error(`${ticketDir} is not a folder.`);
    const tickets = await realpath(join(landedHome(), 'tickets'));
    const real = await realpath(ticketDir);
    if (!isInside(tickets, real) || real === tickets) {
        throw new Error(`${ticketDir} is not inside ${tickets}; it is not removed.`);
    }

    const removed: string[] = [];
    for (const entry of await readdir(real, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const worktree = join(real, entry.name);
        // A worktree has a `.git` file that points at its repository's git folder.
        if (!existsSync(join(worktree, '.git'))) continue;
        const common = await git(worktree, ['rev-parse', '--git-common-dir']).catch(() => null);
        if (common === null) continue;
        const commonDir = await realpath(resolve(worktree, common)).catch(() => null);
        if (commonDir === null || isInside(real, commonDir)) continue;
        try {
            await git(commonDir, ['worktree', 'remove', '--force', worktree]);
            await git(commonDir, ['worktree', 'prune']).catch(() => undefined);
            removed.push(worktree);
            reporter.log(`Removed the worktree ${worktree} (its branch ${branch} is kept)`);
        } catch (error) {
            reporter.log(
                `! git worktree remove failed for ${worktree}: ${error instanceof Error ? error.message : String(error)}; removing the folder`,
            );
            await rm(worktree, { recursive: true, force: true });
            await git(commonDir, ['worktree', 'prune']).catch(() => undefined);
            removed.push(worktree);
        }
    }
    await rm(real, { recursive: true, force: true });
    reporter.log(`Removed the ticket folder ${ticketDir}`);
    return done({ removed, ticketDir });
}

function done(data: Record<string, unknown>): JobOutcome {
    return {
        kind: 'finish',
        finish: { output: TEST_RUN_DONE_OUTPUT, data: JSON.parse(JSON.stringify(data)) },
    };
}

/** One way to start an app: the program, its arguments and the folder it starts in. */
interface OpenCommand {
    readonly command: string;
    readonly args: readonly string[];
    readonly cwd?: string;
}

/** What each app is called in an error message. */
const APP_NAMES: Record<OpenFolderApp, string> = {
    vscode: 'VS Code',
    cursor: 'Cursor',
    terminal: 'a terminal',
    files: 'the file manager',
};

/** The commands to try for `app` on `platform`, in order; the first one installed is used. */
export function openCommands(
    platform: NodeJS.Platform,
    app: OpenFolderApp,
    path: string,
    env: NodeJS.ProcessEnv,
): OpenCommand[] {
    if (platform === 'darwin') {
        switch (app) {
            case 'vscode':
                return [{ command: 'open', args: ['-a', 'Visual Studio Code', path] }];
            case 'cursor':
                return [{ command: 'open', args: ['-a', 'Cursor', path] }];
            case 'terminal':
                return [{ command: 'open', args: ['-a', 'Terminal', path] }];
            case 'files':
                return [{ command: 'open', args: [path] }];
        }
    }
    if (platform === 'win32') {
        const local = env['LOCALAPPDATA'] ?? '';
        switch (app) {
            case 'vscode':
                return [
                    {
                        command: join(local, 'Programs', 'Microsoft VS Code', 'Code.exe'),
                        args: [path],
                    },
                ];
            case 'cursor':
                return [{ command: join(local, 'Programs', 'cursor', 'Cursor.exe'), args: [path] }];
            case 'terminal':
                return [
                    { command: 'wt.exe', args: ['-d', path] },
                    { command: 'powershell.exe', args: ['-NoExit'], cwd: path },
                ];
            case 'files':
                return [{ command: 'explorer.exe', args: [path] }];
        }
    }
    switch (app) {
        case 'vscode':
            return [{ command: 'code', args: [path] }];
        case 'cursor':
            return [{ command: 'cursor', args: [path] }];
        case 'terminal':
            return [
                { command: 'x-terminal-emulator', args: [], cwd: path },
                { command: 'gnome-terminal', args: [`--working-directory=${path}`] },
                { command: 'konsole', args: ['--workdir', path] },
                { command: 'xterm', args: [], cwd: path },
            ];
        case 'files':
            return [{ command: 'xdg-open', args: [path] }];
    }
}

/** How long an app may take to fail before it counts as started. */
const START_GRACE_MS = 3_000;

type StartEnd =
    | { readonly kind: 'started' }
    | { readonly kind: 'missing' }
    | { readonly kind: 'failed'; readonly error: string };

/**
 * Starts one command detached, without a shell: `missing` when the program is not there,
 * `failed` when it exits with an error within a few seconds, else `started`.
 */
function start(open: OpenCommand, cwd: string): Promise<StartEnd> {
    return new Promise((done) => {
        let over = false;
        const end = (result: StartEnd) => {
            if (over) return;
            over = true;
            done(result);
        };
        const stderr: string[] = [];
        let child;
        try {
            child = spawn(open.command, [...open.args], {
                cwd: open.cwd ?? cwd,
                env: childEnv(),
                detached: true,
                stdio: ['ignore', 'ignore', 'pipe'],
                shell: false,
                windowsHide: false,
            });
        } catch (error) {
            end({ kind: 'failed', error: error instanceof Error ? error.message : String(error) });
            return;
        }
        child.stderr?.on('data', (chunk: Buffer) => {
            if (stderr.join('').length < 2000) stderr.push(chunk.toString('utf8'));
        });
        child.once('error', (error: NodeJS.ErrnoException) => {
            end(
                error.code === 'ENOENT'
                    ? { kind: 'missing' }
                    : { kind: 'failed', error: error.message },
            );
        });
        child.once('exit', (code) => {
            const said = stderr.join('').trim();
            if (code === 0 || code === null) end({ kind: 'started' });
            // macOS `open -a` for an app that is not there.
            else if (/Unable to find application/i.test(said)) end({ kind: 'missing' });
            else end({ kind: 'failed', error: said || `exit code ${code}` });
        });
        const timer = setTimeout(() => {
            child.stderr?.destroy();
            child.unref();
            end({ kind: 'started' });
        }, START_GRACE_MS);
        timer.unref();
    });
}

/** `openFolder`: opens a folder of this machine in an app. */
export async function runOpenFolder(context: JobContext, job: WorkerJob): Promise<JobOutcome> {
    const { reporter } = context;
    const spec = job.testRun?.openFolder ?? null;
    if (spec === null) throw new Error('The job has no folder to open.');
    if (!isAbsolute(spec.path)) throw new Error(`${spec.path} is not an absolute path.`);
    const real = await realpath(spec.path).catch(() => null);
    const info = real === null ? null : await stat(real).catch(() => null);
    if (real === null || info === null || !info.isDirectory()) {
        throw new Error(`${spec.path} is not a folder on this machine (it may have been removed).`);
    }
    const roots: string[] = [];
    for (const root of [landedHome(), ...spec.allowedRoots]) {
        if (!isAbsolute(root)) continue;
        const resolved = await realpath(root).catch(() => null);
        if (resolved !== null) roots.push(resolved);
    }
    if (!roots.some((root) => isInside(root, real))) {
        throw new Error(
            `${spec.path} is not inside Landed's folder or a repository folder of this worker; it is not opened.`,
        );
    }
    const name = APP_NAMES[spec.app];
    const commands = openCommands(process.platform, spec.app, real, process.env);
    if (process.env['LANDED_OPEN_DRY_RUN']) {
        const first = commands[0];
        reporter.log(
            `Dry run: would open ${real} in ${name} with ${first === undefined ? '(nothing)' : JSON.stringify([first.command, ...first.args])}${first?.cwd ? ` in ${first.cwd}` : ''}`,
        );
        return done({ path: real, app: spec.app, dryRun: true });
    }
    reporter.status(`Opening ${real} in ${name}`);
    for (const command of commands) {
        const end = await start(command, real);
        if (end.kind === 'missing') continue;
        if (end.kind === 'failed') {
            throw new Error(`Could not open ${real} in ${name}: ${end.error}`);
        }
        reporter.log(`Opened ${real} in ${name} (${command.command})`);
        return done({ path: real, app: spec.app });
    }
    const tried = commands.map(({ command }) => command).join(', ');
    throw new Error(`${name} is not installed on this machine (${tried} not found).`);
}
