import { execFile } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { access, readdir, realpath, stat } from 'node:fs/promises';
import { homedir, userInfo } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { promisify } from 'node:util';
import type { TerminalStart, TerminalTarget } from '@landed/contracts';
import { landedHome } from '../jobs/workspace';
import {
    findCommand,
    ptyLaunch,
    shellProgram,
    type PtyProgram,
    type ShellLookup,
} from './terminal-shell';

// Where a terminal opens and what it runs. The folder must be inside the home folder,
// `<landed home>` or one of the worker's registered repository folders, checked on the real
// path (symbolic links followed), so `..` or a link cannot leave them. What runs is a program
// and an argument array, never a shell command line built from what the browser sent.

const run = promisify(execFile);

/** An open the worker refuses; its message is one line in plain words for the person. */
export class TerminalOpenError extends Error {
    override readonly name = 'TerminalOpenError';
}

/** Whether `child` is `root` or inside it (both real paths). */
function isInside(child: string, root: string): boolean {
    const path = relative(root, child);
    return path === '' || (!path.startsWith('..') && !isAbsolute(path));
}

async function realDirectory(path: string): Promise<string | null> {
    try {
        const real = await realpath(path);
        return (await stat(real)).isDirectory() ? real : null;
    } catch {
        return null;
    }
}

/** The folder a target names, checked against the allowed roots. */
export async function terminalFolder(
    target: TerminalTarget,
    repositoryFolders: readonly string[],
): Promise<string> {
    let wanted: string;
    switch (target.kind) {
        case 'home':
            wanted = homedir();
            break;
        case 'repository':
            if (!repositoryFolders.includes(target.folder)) {
                throw new TerminalOpenError(
                    'That folder is not a repository folder on this worker.',
                );
            }
            wanted = target.folder;
            break;
        case 'ticket': {
            const ticketDir = join(landedHome(), 'tickets', target.ticketKey);
            const worktree =
                target.repositoryKey === null ? null : join(ticketDir, target.repositoryKey);
            if (worktree !== null && (await realDirectory(worktree)) !== null) wanted = worktree;
            else wanted = ticketDir;
            break;
        }
    }
    const folder = await realDirectory(wanted);
    if (folder === null) {
        throw new TerminalOpenError(
            target.kind === 'ticket'
                ? 'This ticket has no folder on this machine yet.'
                : 'That folder does not exist on this machine.',
        );
    }
    const roots = (
        await Promise.all([homedir(), landedHome(), ...repositoryFolders].map(realDirectory))
    ).filter((root): root is string => root !== null);
    if (!roots.some((root) => isInside(folder, root))) {
        throw new TerminalOpenError(
            'Terminals open only in the home folder, Landed’s folder or a repository folder.',
        );
    }
    return folder;
}

/** The folder as a person reads it: `~/…` inside the home folder. */
export function shownFolder(folder: string): string {
    const home = homedir();
    if (folder === home) return '~';
    return isInside(folder, home) ? `~/${relative(home, folder)}` : folder;
}

/** The folder's git branch; null outside a git repository (or on a detached HEAD). */
export async function gitBranch(folder: string): Promise<string | null> {
    try {
        const { stdout } = await run('git', ['-C', folder, 'rev-parse', '--abbrev-ref', 'HEAD'], {
            timeout: 3_000,
        });
        const branch = stdout.trim();
        return branch === '' || branch === 'HEAD' ? null : branch;
    } catch {
        return null;
    }
}

/** Whether Claude Code on this machine has the session (`~/.claude/projects/*\/<id>.jsonl`). */
async function claudeHasSession(sessionId: string): Promise<boolean> {
    const config = process.env['CLAUDE_CONFIG_DIR']?.trim() || join(homedir(), '.claude');
    const projects = join(config, 'projects');
    try {
        for (const entry of await readdir(projects, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue;
            try {
                await access(join(projects, entry.name, `${sessionId}.jsonl`));
                return true;
            } catch {
                // Not in this project.
            }
        }
    } catch {
        // No projects folder.
    }
    return false;
}

/** This machine, for finding programs (synchronous file test; a few calls per open). */
function machine(): ShellLookup {
    let accountShell: string | null = null;
    try {
        accountShell = userInfo().shell;
    } catch {
        // No passwd entry.
    }
    return {
        platform: process.platform,
        env: process.env,
        accountShell,
        isFile: (path) => {
            try {
                if (!statSync(path).isFile()) return false;
                if (process.platform !== 'win32') accessSync(path, constants.X_OK);
                return true;
            } catch {
                return false;
            }
        },
    };
}

/**
 * The program a start runs: `claude`; the login shell (`-l`); or `claude --resume <id>` when
 * Claude Code here has that session, `claude --resume` (its picker) without an id, and plain
 * `claude` for an id it does not have.
 */
export async function terminalProgram(
    start: TerminalStart,
    resumeSessionId: string | null,
): Promise<PtyProgram> {
    const lookup = machine();
    if (start === 'shell') return shellProgram(lookup);
    const claude = findCommand('claude', lookup);
    if (claude === null) {
        throw new TerminalOpenError('Claude Code (claude) is not installed on this machine.');
    }
    if (start === 'resume') {
        if (resumeSessionId === null) {
            return ptyLaunch(claude, ['--resume'], 'claude --resume', lookup);
        }
        if (await claudeHasSession(resumeSessionId)) {
            return ptyLaunch(claude, ['--resume', resumeSessionId], 'claude --resume', lookup);
        }
    }
    return ptyLaunch(claude, [], 'claude', lookup);
}
