import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { WorkerJob } from '@landed/contracts';
import { childEnv } from '../shared/child-process';

// The folder a job works in: a git worktree of the ticket's branch under
// `<project folder>/.landed/worktrees/<KEY>-<n>`, made from the main branch on first use and
// reused afterwards. `.landed/` is kept out of git through `.git/info/exclude`, never the
// project's `.gitignore`. Only the ticket's own `landed/…` branch is ever made; nothing is
// pushed and no other branch is touched.
//
// A test run never touches a ticket's branch: it runs in a new temporary folder, or in a
// throwaway worktree of the project on its own `landed/test-<id>` branch, and both are removed
// (the branch deleted) once its job is over.

const run = promisify(execFile);

/** Landed's folder in a project folder and in each worktree. */
export const LANDED_FOLDER = '.landed';

/** A job that cannot run in its project folder; its message says why, in plain words. */
export class WorkspaceError extends Error {
    override readonly name = 'WorkspaceError';
}

export interface Workspace {
    /** The ticket's worktree. */
    readonly worktree: string;
    /** Where the job runs: the project folder's place inside the worktree. */
    readonly cwd: string;
    /** Whether the worktree was made by this job. */
    readonly created: boolean;
    /** Removes what only this job needed: a test run's folder and branch. */
    readonly dispose: () => Promise<void>;
}

const keep = async (): Promise<void> => undefined;

/** A new temporary folder, removed afterwards. */
async function temporaryWorkspace(log: (line: string) => void): Promise<Workspace> {
    const folder = await mkdtemp(join(tmpdir(), 'landed-test-'));
    log(`Working in a new temporary folder ${folder}`);
    return {
        worktree: folder,
        cwd: folder,
        created: true,
        dispose: () => rm(folder, { recursive: true, force: true }),
    };
}

async function git(cwd: string, args: readonly string[]): Promise<string> {
    try {
        const { stdout } = await run('git', [...args], {
            cwd,
            env: childEnv({ GIT_TERMINAL_PROMPT: '0' }),
            maxBuffer: 10 * 1024 * 1024,
        });
        return stdout.trim();
    } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
            throw new WorkspaceError('git not found on PATH — install git on this worker.');
        }
        const stderr =
            error instanceof Error && 'stderr' in error && typeof error.stderr === 'string'
                ? error.stderr.trim()
                : '';
        throw new WorkspaceError(
            `git ${args[0] ?? ''} failed in ${cwd}${stderr === '' ? '' : `: ${stderr}`}`,
        );
    }
}

async function succeeds(cwd: string, args: readonly string[]): Promise<boolean> {
    try {
        await git(cwd, args);
        return true;
    } catch {
        return false;
    }
}

/** Adds `.landed/` to the repository's `info/exclude` once. */
async function excludeLandedFolder(folder: string): Promise<void> {
    const commonDir = await git(folder, ['rev-parse', '--git-common-dir']);
    const infoDir = join(isAbsolute(commonDir) ? commonDir : resolve(folder, commonDir), 'info');
    const exclude = join(infoDir, 'exclude');
    let text = '';
    try {
        text = await readFile(exclude, 'utf8');
    } catch {
        // No exclude file yet.
    }
    const pattern = `${LANDED_FOLDER}/`;
    if (text.split(/\r?\n/).some((line) => line.trim() === pattern)) return;
    await mkdir(infoDir, { recursive: true });
    const prefix = text === '' || text.endsWith('\n') ? '' : '\n';
    await writeFile(exclude, `${text}${prefix}# Landed's worktrees and run folders\n${pattern}\n`);
}

/** The worktree folder's name: the ticket's branch without `landed/` (`WEB-12`). */
function worktreeName(branch: string): string {
    return branch.replace(/^landed\//, '').replace(/[^A-Za-z0-9._-]+/g, '-');
}

/** Makes sure the ticket's branch has its worktree, and says where the job runs. */
export async function prepareWorkspace(
    job: Pick<WorkerJob, 'project' | 'branch' | 'testRun'>,
    log: (line: string) => void,
): Promise<Workspace> {
    if (job.project === null) return temporaryWorkspace(log);
    const workspace = await ticketWorkspace(job.project, job.branch, log);
    if (job.testRun === null) return workspace;
    const folder = job.project.folder;
    return {
        ...workspace,
        dispose: async () => {
            await git(folder, ['worktree', 'remove', '--force', workspace.worktree]).catch(() =>
                rm(workspace.worktree, { recursive: true, force: true }),
            );
            await git(folder, ['worktree', 'prune']).catch(() => undefined);
            await git(folder, ['branch', '-D', job.branch]).catch(() => undefined);
            log(`Removed the test worktree and its branch ${job.branch}`);
        },
    };
}

/** The ticket's worktree in the project folder, made on first use. */
async function ticketWorkspace(
    project: NonNullable<WorkerJob['project']>,
    branch: string,
    log: (line: string) => void,
): Promise<Workspace> {
    const job = { branch };
    const { folder, mainBranch } = project;
    if (!isAbsolute(folder)) {
        throw new WorkspaceError(`The project folder ${folder} is not an absolute path.`);
    }
    const info = await stat(folder).catch(() => null);
    if (info === null || !info.isDirectory()) {
        throw new WorkspaceError(
            `The project folder ${folder} does not exist on this worker. Set the project's folder to where its repository is on this machine.`,
        );
    }
    if (!(await succeeds(folder, ['rev-parse', '--is-inside-work-tree']))) {
        throw new WorkspaceError(`The project folder ${folder} is not a git repository.`);
    }
    if (!/^landed\/[A-Za-z0-9._-]+$/.test(job.branch)) {
        throw new WorkspaceError(`The ticket branch ${job.branch} is not a Landed branch.`);
    }
    await git(folder, ['check-ref-format', '--branch', job.branch]);
    if (
        mainBranch.startsWith('-') ||
        !(await succeeds(folder, ['check-ref-format', '--branch', mainBranch]))
    ) {
        throw new WorkspaceError(`The main branch ${mainBranch} is not a valid branch name.`);
    }

    const top = await realpath(await git(folder, ['rev-parse', '--show-toplevel']));
    const inside = relative(top, await realpath(folder));
    await excludeLandedFolder(folder);

    const worktree = join(folder, LANDED_FOLDER, 'worktrees', worktreeName(job.branch));
    const cwd = inside === '' ? worktree : join(worktree, inside);
    const existing = await stat(worktree).catch(() => null);
    if (existing !== null) {
        const head = await git(worktree, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => null);
        if (head !== job.branch) {
            throw new WorkspaceError(
                `${worktree} exists but is not the worktree of ${job.branch}. Remove it, or check out ${job.branch} there.`,
            );
        }
        log(`Using the worktree of ${job.branch} at ${worktree}`);
        return { worktree, cwd, created: false, dispose: keep };
    }

    await git(folder, ['worktree', 'prune']);
    await mkdir(join(folder, LANDED_FOLDER, 'worktrees'), { recursive: true });
    if (await succeeds(folder, ['show-ref', '--verify', '--quiet', `refs/heads/${job.branch}`])) {
        await git(folder, ['worktree', 'add', worktree, job.branch]);
        log(`Checked out ${job.branch} in a new worktree at ${worktree}`);
    } else {
        if (
            !(await succeeds(folder, [
                'rev-parse',
                '--verify',
                '--quiet',
                `${mainBranch}^{commit}`,
            ]))
        ) {
            throw new WorkspaceError(
                `The main branch ${mainBranch} does not exist in ${folder}; the ticket branch is made from it.`,
            );
        }
        await git(folder, ['worktree', 'add', '-b', job.branch, worktree, mainBranch]);
        log(`Made ${job.branch} from ${mainBranch} in a new worktree at ${worktree}`);
    }
    return { worktree, cwd, created: true, dispose: keep };
}
