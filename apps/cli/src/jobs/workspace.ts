import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
    maskCredentials,
    TICKET_FOLDER,
    type JobRepository,
    type RepoChange,
    type TicketWorkspaceReport,
    type WorkerJob,
} from '@landed/contracts';
import { childEnv } from '../shared/child-process';

// The folder a job works in. Each ticket has its folder on the worker,
// `<landed home>/tickets/<KEY>-<n>/`, made by its first job. A job that needs repositories gets
// a git worktree of each at `<key>/`, on the ticket's branch `landed/<KEY>-<n>` in that
// repository, made from the repository's main branch when a job first needs it and reused
// afterwards, so a ticket that never touches code makes no branch. A job without repositories
// works in the ticket's scratch folder `_work/`. `<landed home>` is `~/.landed`,
// or `LANDED_HOME`. The worktrees' metadata lives in each repository's `.git`, and `.landed/`
// (an agent's run folder in its worktree) is kept out of git through `.git/info/exclude`, never
// the repository's `.gitignore`. Only the ticket's own `landed/…` branch is ever made, and no
// other branch is touched. Nothing is pushed here: only a Push & PR block pushes, and only the
// ticket's branch (push.ts).
//
// A test run never touches a ticket's branch: it runs in a new temporary folder, or in a
// throwaway ticket folder `tickets/test-<id>/` on `landed/test-<id>` branches, and both are
// removed (the branches deleted) once its job is over. A folder dialog works in no folder, and
// "Help me write" that looks at the code reads the primary repository's own folder.
//
// A new ticket branch starts from a fresh main: the remote's main branch is fetched first
// (`git fetch --quiet --no-tags <remote> <main>`, which only moves the remote-tracking ref, never
// the person's own checkout) and the branch is made from `<remote>/<main>`; without a remote, or
// when the fetch fails or times out, from the local main branch, and the log says which. An
// existing ticket branch is never rebased.

const run = promisify(execFile);

/** Landed's folder in each worktree: an agent's run folder goes there. */
export const LANDED_FOLDER = '.landed';

/** The folder of Landed's tickets on this worker: `LANDED_HOME`, else `~/.landed`. */
export function landedHome(): string {
    const fromEnv = process.env['LANDED_HOME']?.trim() ?? '';
    return fromEnv === '' ? join(homedir(), LANDED_FOLDER) : resolve(fromEnv);
}

/** A job that cannot run in its project's repositories; its message says why, in plain words. */
export class WorkspaceError extends Error {
    override readonly name = 'WorkspaceError';
}

/** The ticket's scratch folder, where a job without repositories works. */
export const SCRATCH_FOLDER = '_work';

/** One repository's worktree in the ticket's folder. */
export interface RepoWorktree {
    readonly repository: JobRepository;
    /** `<ticket folder>/<key>`. */
    readonly worktree: string;
    /** Where work in it happens: the repository folder's place inside the worktree. */
    readonly cwd: string;
    /** `landed/WEB-12`. */
    readonly branch: string;
}

export interface Workspace {
    /** The ticket's folder: the parent of every repository's worktree (or a temporary folder). */
    readonly ticketDir: string;
    /** The job's repositories' worktrees, the primary one first; none without repositories. */
    readonly repos: readonly RepoWorktree[];
    /**
     * Where a job runs by default: the primary repository, or the ticket's scratch folder (or
     * the temporary folder).
     */
    readonly cwd: string;
    /** Whether a worktree was made by this job. */
    readonly created: boolean;
    /** Removes what only this job needed: a test run's folder and branches. */
    readonly dispose: () => Promise<void>;
    /** A ticket's job: its folder and worktrees, reported to Landed; null otherwise. */
    readonly report?: TicketWorkspaceReport | null;
}

const keep = async (): Promise<void> => undefined;

/** A new temporary folder, removed afterwards. */
async function temporaryWorkspace(log: (line: string) => void): Promise<Workspace> {
    const folder = await mkdtemp(join(tmpdir(), 'landed-test-'));
    log(`Working in a new temporary folder ${folder}`);
    return {
        ticketDir: folder,
        repos: [],
        cwd: folder,
        created: true,
        // Retried a few times: on Windows a process that just ended can hold the folder for
        // a moment (EBUSY, EPERM).
        dispose: () => rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }),
    };
}

/**
 * "Help me write" that looks at the code: the project's primary repository folder itself, as
 * it is, read only; no worktree and no branch are made, and nothing is removed afterwards.
 */
async function primaryRepoFolder(
    project: WorkerJob['project'],
    log: (line: string) => void,
): Promise<Workspace> {
    const primary =
        project?.repositories.find(({ primary }) => primary) ?? project?.repositories[0];
    if (primary === undefined) throw new WorkspaceError('The help has no repository to read.');
    const named = `The repository "${primary.key}"`;
    if (!isAbsolute(primary.folder)) {
        throw new WorkspaceError(`${named}: its folder ${primary.folder} is not an absolute path.`);
    }
    const info = await stat(primary.folder).catch(() => null);
    if (info === null || !info.isDirectory()) {
        throw new WorkspaceError(
            `${named}: its folder ${primary.folder} does not exist on this worker. Set the repository's folder to where it is on this machine.`,
        );
    }
    log(`Reading ${primary.key} in ${primary.folder} (read only)`);
    return {
        ticketDir: primary.folder,
        repos: [],
        cwd: primary.folder,
        created: false,
        dispose: keep,
    };
}

/**
 * Runs git in `cwd` without prompts (stopped after `timeoutMs` when given); its trimmed stdout,
 * or a `WorkspaceError` with stderr.
 */
export async function git(
    cwd: string,
    args: readonly string[],
    options: { readonly timeoutMs?: number } = {},
): Promise<string> {
    try {
        // Windows: paths past 260 characters (a deep repository in `<landed home>/tickets/…`)
        // fail with "Filename too long" unless git uses long paths.
        const longPaths = process.platform === 'win32' ? ['-c', 'core.longpaths=true'] : [];
        const { stdout } = await run('git', [...longPaths, ...args], {
            cwd,
            env: childEnv({ GIT_TERMINAL_PROMPT: '0' }),
            maxBuffer: 64 * 1024 * 1024,
            ...(options.timeoutMs === undefined
                ? {}
                : { timeout: options.timeoutMs, killSignal: 'SIGKILL' as const }),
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

/** Whether git exits 0 in `cwd`. */
export async function succeeds(cwd: string, args: readonly string[]): Promise<boolean> {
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
    await writeFile(exclude, `${text}${prefix}# Landed's run folders\n${pattern}\n`);
}

/** The ticket folder's name: the ticket's branch without `landed/` (`WEB-12`). */
function ticketFolderName(branch: string): string {
    return branch.replace(/^landed\//, '').replace(/[^A-Za-z0-9._-]+/g, '-');
}

/** Whether `branch` is a ticket's `landed/…` branch. */
export const isLandedBranch = (branch: string): boolean => /^landed\/[A-Za-z0-9._-]+$/.test(branch);

/** The ticket's folder on this worker: `<landed home>/tickets/<KEY>-<n>`. */
export const ticketDirOf = (branch: string): string =>
    join(landedHome(), 'tickets', ticketFolderName(branch));

/** How long the fetch of a remote's main branch may take before a ticket branch is made. */
const FETCH_TIMEOUT_MS = 30_000;

/** A remote URL without its scheme, user, password, `.git` and trailing slash, to compare two. */
function comparableUrl(url: string): string {
    return url
        .trim()
        .replace(/^[a-z+]+:\/\//i, '')
        .replace(/^[^@/]*@/, '')
        .replace(/:(?!\d)/, '/')
        .replace(/\/+$/, '')
        .replace(/\.git$/, '')
        .toLowerCase();
}

/**
 * The remote a repository's main branch is fetched from: the one whose URL is the repository's
 * remote URL, else `origin`; null when the folder has neither.
 */
export async function remoteOf(folder: string, remoteUrl: string | null): Promise<string | null> {
    const names = (await git(folder, ['remote']).catch(() => ''))
        .split('\n')
        .map((name) => name.trim())
        .filter((name) => name !== '');
    if (remoteUrl !== null && remoteUrl.trim() !== '') {
        const wanted = comparableUrl(remoteUrl);
        for (const name of names) {
            const url = await git(folder, ['remote', 'get-url', name]).catch(() => '');
            if (url !== '' && comparableUrl(url) === wanted) return name;
        }
    }
    return names.includes('origin') ? 'origin' : null;
}

/** `refs/remotes/<remote>/<main>` when it exists, as `<remote>/<main>`. */
async function remoteMainOf(
    folder: string,
    remote: string | null,
    mainBranch: string,
): Promise<string | null> {
    if (remote === null) return null;
    const ref = `refs/remotes/${remote}/${mainBranch}`;
    return (await succeeds(folder, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]))
        ? `${remote}/${mainBranch}`
        : null;
}

/**
 * Where a new ticket branch starts: `<remote>/<main>` after fetching it, else the local main
 * branch; `said` is the log line's end ("from origin/main (fetched)").
 */
async function freshBaseOf(
    repository: JobRepository,
    log: (line: string) => void,
): Promise<{ base: string; said: string }> {
    const { folder, mainBranch, key, remoteUrl } = repository;
    const remote = await remoteOf(folder, remoteUrl);
    if (remote === null) {
        return { base: mainBranch, said: `from local ${mainBranch} (no remote to fetch)` };
    }
    try {
        await git(folder, ['fetch', '--quiet', '--no-tags', remote, mainBranch], {
            timeoutMs: FETCH_TIMEOUT_MS,
        });
    } catch (error) {
        const why = error instanceof Error ? error.message : String(error);
        const said = maskCredentials(why)
            .replace(/\s*\n\s*/g, ' ')
            .slice(0, 500);
        log(`${key}: could not fetch ${remote}: ${said}`);
        return { base: mainBranch, said: `from local ${mainBranch} (could not fetch ${remote})` };
    }
    const remoteMain = await remoteMainOf(folder, remote, mainBranch);
    if (remoteMain === null) {
        return {
            base: mainBranch,
            said: `from local ${mainBranch} (${remote} has no ${mainBranch})`,
        };
    }
    return { base: remoteMain, said: `from ${remoteMain} (fetched)` };
}

/** `LANDED_REPO_<KEY>`: the environment variable with a repository's worktree. */
export const repoVariable = (key: string): string =>
    `LANDED_REPO_${key.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;

/**
 * The variables that tell a script or an agent's commands where the ticket's repositories are:
 * `LANDED_TICKET_DIR` and `LANDED_REPO_<KEY>` for each.
 */
export function workspaceEnv(workspace: Workspace): Record<string, string> {
    return {
        LANDED_TICKET_DIR: workspace.ticketDir,
        ...Object.fromEntries(
            workspace.repos.map(({ repository, cwd }) => [repoVariable(repository.key), cwd]),
        ),
    };
}

/**
 * Makes the ticket's folder, makes sure each of the job's repositories has the ticket's
 * worktree (the others are left alone), and says where the job runs: the primary repository,
 * or the ticket's scratch folder when the job needs none.
 */
export async function prepareWorkspace(
    job: Pick<WorkerJob, 'project' | 'branch' | 'testRun'> & Partial<Pick<WorkerJob, 'branchFrom'>>,
    log: (line: string) => void,
): Promise<Workspace> {
    if (job.testRun?.folder === 'none') {
        // A folder dialog works in no folder.
        return { ticketDir: homedir(), repos: [], cwd: homedir(), created: false, dispose: keep };
    }
    if (job.testRun?.folder === 'repo') return primaryRepoFolder(job.project, log);
    if (job.project === null) return temporaryWorkspace(log);
    const test = job.testRun !== null;
    if (test && job.project.repositories.length === 0) return temporaryWorkspace(log);
    const branch = job.branch;
    if (!isLandedBranch(branch)) {
        throw new WorkspaceError(`The ticket branch ${branch} is not a Landed branch.`);
    }
    const ticketDir = ticketDirOf(branch);
    const ordered = [...job.project.repositories].sort(
        (a, b) => Number(b.primary) - Number(a.primary),
    );
    const repos: RepoWorktree[] = [];
    let created = false;
    const dispose = async () => {
        for (const repo of repos) {
            const folder = repo.repository.folder;
            await git(folder, ['worktree', 'remove', '--force', repo.worktree]).catch(() =>
                rm(repo.worktree, { recursive: true, force: true }),
            );
            await git(folder, ['worktree', 'prune']).catch(() => undefined);
            await git(folder, ['branch', '-D', branch]).catch(() => undefined);
        }
        await rm(ticketDir, { recursive: true, force: true });
        log(`Removed the test folder ${ticketDir} and its branches ${branch}`);
    };
    await mkdir(ticketDir, { recursive: true });
    try {
        for (const repository of ordered) {
            const made = await repoWorktree(
                repository,
                ticketDir,
                branch,
                log,
                !test,
                test ? null : (job.branchFrom ?? null),
            );
            repos.push(made.repo);
            created ||= made.created;
        }
    } catch (error) {
        if (test) await dispose().catch(() => undefined);
        throw error;
    }
    const report: TicketWorkspaceReport | null = test
        ? null
        : {
              ticketDir,
              home: homedir(),
              repos: repos.map(({ repository, worktree, branch: on }) => ({
                  key: repository.key,
                  path: worktree,
                  branch: on,
              })),
          };
    const primary = repos[0];
    if (primary !== undefined) {
        return {
            ticketDir,
            repos,
            cwd: primary.cwd,
            created,
            dispose: test ? dispose : keep,
            report,
        };
    }
    const scratch = join(ticketDir, SCRATCH_FOLDER);
    await mkdir(scratch, { recursive: true });
    log(`Working in the ticket's scratch folder ${scratch}`);
    return { ticketDir, repos, cwd: scratch, created: false, dispose: keep, report };
}

/** The git directory all worktrees of a repository share, as a real path. */
async function commonDirOf(folder: string): Promise<string | null> {
    const common = await git(folder, ['rev-parse', '--git-common-dir']).catch(() => null);
    if (common === null) return null;
    return realpath(resolve(folder, common)).catch(() => null);
}

/** Checks one repository and makes sure the ticket's worktree of it exists. */
async function repoWorktree(
    repository: JobRepository,
    ticketDir: string,
    branch: string,
    log: (line: string) => void,
    fetchMain: boolean,
    branchFrom: string | null,
): Promise<{ repo: RepoWorktree; created: boolean }> {
    const { folder, mainBranch, key } = repository;
    const named = `The repository "${key}"`;
    if (!isAbsolute(folder)) {
        throw new WorkspaceError(`${named}: its folder ${folder} is not an absolute path.`);
    }
    const info = await stat(folder).catch(() => null);
    if (info === null || !info.isDirectory()) {
        throw new WorkspaceError(
            `${named}: its folder ${folder} does not exist on this worker. Set the repository's folder to where it is on this machine.`,
        );
    }
    if (!(await succeeds(folder, ['rev-parse', '--is-inside-work-tree']))) {
        throw new WorkspaceError(`${named}: its folder ${folder} is not a git repository.`);
    }
    await git(folder, ['check-ref-format', '--branch', branch]);
    if (
        mainBranch.startsWith('-') ||
        !(await succeeds(folder, ['check-ref-format', '--branch', mainBranch]))
    ) {
        throw new WorkspaceError(`${named}: its main branch ${mainBranch} is not a valid name.`);
    }
    if (!(await succeeds(folder, ['rev-parse', '--verify', '--quiet', `${mainBranch}^{commit}`]))) {
        throw new WorkspaceError(
            `${named}: its main branch ${mainBranch} does not exist in ${folder}; the ticket branch is made from it.`,
        );
    }

    const top = await realpath(await git(folder, ['rev-parse', '--show-toplevel']));
    const inside = relative(top, await realpath(folder));
    await excludeLandedFolder(folder);

    const worktree = join(ticketDir, key);
    const cwd = inside === '' ? worktree : join(worktree, inside);
    const result = (created: boolean) => ({ repo: { repository, worktree, cwd, branch }, created });
    const existing = await stat(worktree).catch(() => null);
    if (existing !== null) {
        const head = await git(worktree, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => null);
        const same = (await commonDirOf(worktree)) === (await commonDirOf(folder));
        if (head !== branch || !same) {
            throw new WorkspaceError(
                `${named}: ${worktree} exists but is not its worktree of ${branch}. Remove it, or check out ${branch} of ${folder} there.`,
            );
        }
        log(`${key}: using the worktree of ${branch} at ${worktree}`);
        return result(false);
    }

    await git(folder, ['worktree', 'prune']);
    await mkdir(ticketDir, { recursive: true });
    if (await succeeds(folder, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])) {
        const elsewhere = await worktreeOfBranch(folder, branch);
        if (elsewhere !== null) {
            // A ticket from before ticket folders: its worktree moves to the new place.
            await git(folder, ['worktree', 'move', elsewhere, worktree]).catch(() => {
                throw new WorkspaceError(
                    `${named}: ${branch} is checked out at ${elsewhere}. Remove that worktree (git worktree remove) so Landed can make it at ${worktree}.`,
                );
            });
            log(`${key}: moved the worktree of ${branch} from ${elsewhere} to ${worktree}`);
            return result(false);
        }
        await git(folder, ['worktree', 'add', worktree, branch]);
        log(`${key}: checked out ${branch} in a new worktree at ${worktree}`);
    } else {
        // A sub-ticket's branch starts from its parent's (as this machine has it); a test
        // run's throwaway branch from the local main branch, without a fetch.
        const parentHere =
            branchFrom !== null &&
            isLandedBranch(branchFrom) &&
            (await succeeds(folder, [
                'show-ref',
                '--verify',
                '--quiet',
                `refs/heads/${branchFrom}`,
            ]));
        if (branchFrom !== null && !parentHere) {
            log(`${key}: the parent's branch ${branchFrom} is not on this machine`);
        }
        const { base, said } = parentHere
            ? { base: branchFrom, said: `from ${branchFrom} (its parent's branch)` }
            : fetchMain
              ? await freshBaseOf(repository, log)
              : { base: mainBranch, said: `from ${mainBranch}` };
        // `--no-track`: the ticket branch never follows the main branch upstream.
        await git(folder, ['worktree', 'add', '--no-track', '-b', branch, worktree, base]);
        log(`${key}: made ${branch} ${said} in a new worktree at ${worktree}`);
    }
    return result(true);
}

/** The worktree that has `branch` checked out, if any. */
export async function worktreeOfBranch(folder: string, branch: string): Promise<string | null> {
    const listed = await git(folder, ['worktree', 'list', '--porcelain']);
    let path: string | null = null;
    for (const line of listed.split('\n')) {
        if (line.startsWith('worktree ')) path = line.slice('worktree '.length);
        if (line === `branch refs/heads/${branch}` && path !== null) return path;
    }
    return null;
}

/** A fingerprint of each repository's worktree, by key, to tell whether a job changed it. */
export type RepoStates = ReadonlyMap<string, string>;

async function untrackedFiles(worktree: string): Promise<string[]> {
    const listed = await git(worktree, ['ls-files', '--others', '--exclude-standard', '-z']);
    return listed.split('\0').filter((file) => file !== '');
}

/** Each repository's HEAD, its uncommitted changes and its new files, as one hash. */
export async function repoStates(workspace: Workspace): Promise<RepoStates> {
    const states = new Map<string, string>();
    for (const { repository, worktree } of workspace.repos) {
        try {
            const head = await git(worktree, ['rev-parse', 'HEAD']);
            const diff = await git(worktree, ['diff', 'HEAD', '--binary']);
            const stamps = await Promise.all(
                (await untrackedFiles(worktree)).map(async (file) => {
                    const info = await stat(join(worktree, file)).catch(() => null);
                    return `${file}:${info?.size ?? 0}:${info?.mtimeMs ?? 0}`;
                }),
            );
            const hash = createHash('sha256')
                .update(`${head}\0${diff}\0${stamps.join('\n')}`)
                .digest('hex');
            states.set(repository.key, hash);
        } catch {
            // Counted as changed afterwards, when it can be read then.
        }
    }
    return states;
}

/** `3 files changed, 10 insertions(+), 2 deletions(-)` as numbers. */
function shortstatOf(text: string): { files: number; insertions: number; deletions: number } {
    const number = (pattern: RegExp) => Number(pattern.exec(text)?.[1] ?? 0);
    return {
        files: number(/(\d+) files? changed/),
        insertions: number(/(\d+) insertions?\(\+\)/),
        deletions: number(/(\d+) deletions?\(-\)/),
    };
}

/** How many lines a new file has; 0 for one that is binary or too big to read. */
async function lineCount(file: string): Promise<number> {
    const info = await stat(file).catch(() => null);
    if (info === null || !info.isFile() || info.size > 5 * 1024 * 1024) return 0;
    const content = await readFile(file).catch(() => null);
    if (content === null || content.length === 0 || content.includes(0)) return 0;
    const lines = content.toString('utf8').split('\n').length;
    return content[content.length - 1] === 0x0a ? lines - 1 : lines;
}

/**
 * Where the ticket's branch left the main branch: its merge base with the local main branch or
 * with `<remote>/<main>` (a branch made from a fetched main), whichever is newer.
 */
async function changeBaseOf(worktree: string, repository: JobRepository): Promise<string> {
    const local = await git(worktree, ['merge-base', repository.mainBranch, 'HEAD']);
    const remoteMain = await remoteMainOf(
        repository.folder,
        await remoteOf(repository.folder, repository.remoteUrl),
        repository.mainBranch,
    ).catch(() => null);
    if (remoteMain === null) return local;
    const remote = await git(worktree, ['merge-base', remoteMain, 'HEAD']).catch(() => null);
    if (remote === null || remote === local) return local;
    return (await succeeds(worktree, ['merge-base', '--is-ancestor', local, remote]))
        ? remote
        : local;
}

/**
 * Each repository's changes on the ticket's branch since its main branch: files changed,
 * insertions and deletions (`git diff --shortstat` of the worktree against where the branch
 * left the main branch, so uncommitted changes count, and new files too), the commits on the
 * branch (`git log <main>..HEAD`), and whether the job changed it since `before`.
 */
export async function repoChangesOf(
    workspace: Workspace,
    before: RepoStates,
    log: (line: string) => void,
): Promise<RepoChange[]> {
    const after = await repoStates(workspace);
    const changes: RepoChange[] = [];
    for (const { repository, worktree, branch } of workspace.repos) {
        try {
            const base = await changeBaseOf(worktree, repository);
            const diff = shortstatOf(await git(worktree, ['diff', '--shortstat', base]));
            const untracked = await untrackedFiles(worktree);
            let added = 0;
            for (const file of untracked) added += await lineCount(join(worktree, file));
            const commits = (await git(worktree, ['log', '--format=%H', `${base}..HEAD`]))
                .split('\n')
                .filter((line) => line.trim() !== '').length;
            const was = before.get(repository.key);
            const now = after.get(repository.key);
            changes.push({
                key: repository.key,
                branch,
                path: worktree,
                files: diff.files + untracked.length,
                insertions: diff.insertions + added,
                deletions: diff.deletions,
                commits,
                changedByJob: was === undefined || now === undefined || was !== now,
            });
        } catch (error) {
            log(
                `! Could not read the changes of ${repository.key}: ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    }
    if (changes.length > 0) {
        const summary = changes
            .map(
                (change) =>
                    `${change.key}: ${change.files} files, +${change.insertions} −${change.deletions}, ${change.commits} commits${change.changedByJob ? ' (changed by this job)' : ''}`,
            )
            .join('; ');
        log(`Changes since the main branch — ${summary}`);
    }
    return changes;
}

/**
 * Where a script runs: its repository's worktree by key, the ticket's folder for `@ticket`, the
 * primary repository (or the scratch folder) by default. A key that is not one of the job's
 * repositories throws `WorkspaceError`.
 */
export function scriptCwdOf(workspace: Workspace, runIn: string | null): string {
    if (runIn === null) return workspace.cwd;
    if (runIn === TICKET_FOLDER) return workspace.ticketDir;
    const repo = workspace.repos.find(({ repository }) => repository.key === runIn);
    if (repo === undefined) {
        const known = workspace.repos.map(({ repository }) => repository.key).join(', ');
        throw new WorkspaceError(
            `The block runs in the repository "${runIn}", which is not one of its repositories${known === '' ? '' : ` (${known})`}.`,
        );
    }
    return repo.cwd;
}
