import { lstat, mkdir, rm } from 'node:fs/promises';
import { dirname, join, posix, sep } from 'node:path';
import {
    changeBranchOf,
    isFolderItem,
    LANDED_BRANCH_PREFIX,
    PR_STATUS_DATA,
    REPO_JOB_DONE_OUTPUT,
    REPO_WRITE_DATA,
    repoPathOf,
    type BranchPrStatus,
    type ItemFile,
    type PrStatusResult,
    type PushJobSpec,
    type ItemChangeState,
    type RepoWriteResult,
    type WorkerJob,
    type WriteRepoSpec,
} from '@landed/contracts';
import { gh, ghReady, GitHubApi, gitHubRepoOf, listOf, parsedJson, textOf } from './github';
import type { JobContext, JobOutcome } from './job-context';
import { prWayOf, prWithApi, prWithGh, pushBranch } from './push';
import { repoPlace } from './repo-skills';
import { writeInside, type SkillBlobSource } from './skill-folders';
import {
    git,
    landedHome,
    succeeds,
    worktreeOfBranch,
    WorkspaceError,
    type RepoWorktree,
} from './workspace';

// Items changed in a repository through Landed's own branch, and those branches' pull requests.
//
// `writeRepo` never touches the person's checkout or the main branch, and never force-pushes:
//   git ls-remote <remote> refs/heads/landed/<kind>-<name>     where the branch is on the remote
//   git fetch --no-tags <remote> refs/heads/landed/<kind>-<name>  (when it is there)
//   git worktree add --detach <landed home>/item-writes/<id> <start>
// <start> is the main branch when the branch does not exist or the main branch already has it
// (merged), else the branch where it is — local or on the remote, whichever has the other —
// so a branch that moved gets a new commit on top. A local branch and a remote one that
// diverged fail. The whole item is written there (a skill's folder emptied first, so files
// that are gone are removed), then
//   git add -A -- <item path>  and  git commit --no-verify -m <title>
//   git update-ref refs/heads/landed/<kind>-<name> HEAD
//   git push <remote> refs/heads/landed/<kind>-<name>:refs/heads/landed/<kind>-<name>  (push.ts)
// and the pull request is opened, or the open one's title and body updated, with `gh` or the
// REST API (push.ts). The throwaway worktree is removed; the branch is kept.
//
// `prStatus` reads each branch's pull request: `gh pr view <branch> --json number,url,state`,
// or `GET /repos/<o>/<r>/pulls?head=<o>:<branch>&state=all` with the token secret.

/**
 * Refuses a path inside `root` that goes through a symbolic link: a write there could land
 * outside the folder. Parts that do not exist yet are fine.
 */
export async function assertNoLinkOnPath(root: string, relative: string): Promise<void> {
    let current = root;
    for (const part of relative.split('/').filter((one) => one !== '')) {
        if (part === '..' || part === '.') {
            throw new WorkspaceError(`The path ${relative} leaves its folder.`);
        }
        current = join(current, part);
        const info = await lstat(current).catch(() => null);
        if (info === null) return;
        if (info.isSymbolicLink()) {
            throw new WorkspaceError(
                `${relative} goes through a symbolic link (${current}); Landed never writes through one.`,
            );
        }
    }
}

/**
 * Writes an item's files at `target`: a skill's folder (emptied first, so a file that is gone
 * is removed), or an agent's or instruction's one file. Text as it is, binary files by their
 * bytes from Landed, executable files 0755 (others 0644).
 */
export async function writeItemFiles(
    target: string,
    folder: boolean,
    files: readonly ItemFile[],
    blobs: SkillBlobSource,
): Promise<void> {
    const contentOf = async (file: ItemFile) =>
        file.blob === null ? file.content : await blobs(file.blob.sha256);
    if (folder) {
        await rm(target, { recursive: true, force: true });
        await mkdir(target, { recursive: true });
        for (const file of files) {
            await writeInside(
                target,
                file.path,
                await contentOf(file),
                file.executable ? 0o755 : 0o644,
            );
        }
        return;
    }
    const [file] = files;
    if (file === undefined) throw new WorkspaceError('The item has no file to write.');
    await rm(target, { force: true });
    const name = target.split(sep).pop() ?? '';
    await writeInside(
        dirname(target),
        name,
        await contentOf(file),
        file.executable ? 0o755 : 0o644,
    );
}

/** Commits what is staged with Landed's name when git has none; whether a commit was made. */
async function commitStaged(dir: string, path: string, message: string): Promise<boolean> {
    if (await succeeds(dir, ['diff', '--cached', '--quiet', '--', path])) return false;
    const named = (await git(dir, ['config', 'user.email']).catch(() => '')) !== '';
    const identity = named ? [] : ['-c', 'user.name=Landed', '-c', 'user.email=landed@localhost'];
    await git(dir, [...identity, 'commit', '--no-verify', '--quiet', '-m', message]);
    return true;
}

/** Where the item's branch starts: the main branch, or where the branch is now. */
async function startOf(
    context: JobContext,
    top: string,
    main: { head: string; name: string },
    branch: string,
    remote: string,
    key: string,
): Promise<{ start: string; base: 'main' | 'branch' }> {
    const { reporter } = context;
    const local = await git(top, [
        'rev-parse',
        '--verify',
        '--quiet',
        `refs/heads/${branch}`,
    ]).catch(() => '');
    let remoteSha = '';
    if (await succeeds(top, ['remote', 'get-url', remote])) {
        const listed = await git(top, ['ls-remote', remote, `refs/heads/${branch}`]);
        remoteSha = listed.split(/\s+/)[0] ?? '';
        if (remoteSha !== '') {
            await git(top, ['fetch', '--quiet', '--no-tags', remote, `refs/heads/${branch}`]);
            reporter.log(`${branch} is on ${remote} at ${remoteSha.slice(0, 7)}`);
        }
    }
    let current = local || remoteSha;
    if (local !== '' && remoteSha !== '' && local !== remoteSha) {
        if (await succeeds(top, ['merge-base', '--is-ancestor', local, remoteSha])) {
            current = remoteSha;
        } else if (!(await succeeds(top, ['merge-base', '--is-ancestor', remoteSha, local]))) {
            throw new WorkspaceError(
                `${branch} in ${key} and on ${remote} have diverged. Landed never force-pushes: merge ${remote}/${branch} into ${branch} (or delete one of them), then save again.`,
            );
        }
    }
    if (current === '') {
        reporter.log(`Making ${branch} from ${main.name} (${main.head.slice(0, 7)})`);
        return { start: main.head, base: 'main' };
    }
    if (await succeeds(top, ['merge-base', '--is-ancestor', current, main.head])) {
        reporter.log(
            `${main.name} already has ${branch} (${current.slice(0, 7)}): starting again from ${main.name}`,
        );
        return { start: main.head, base: 'main' };
    }
    reporter.log(`Adding a commit on top of ${branch} (${current.slice(0, 7)})`);
    return { start: current, base: 'branch' };
}

/** `writeRepo`: the item written on its branch, committed, pushed and its pull request. */
export async function runWriteRepo(context: JobContext, job: WorkerJob): Promise<JobOutcome> {
    const repository = job.project?.repositories[0];
    const spec: WriteRepoSpec | null = job.testRun?.writeRepo ?? null;
    if (repository === undefined || spec === null) {
        throw new Error('The job has no item or repository to write.');
    }
    const { reporter } = context;
    const { top, prefix, head, mainBranch } = await repoPlace(repository);
    const itemPath = posix.normalize(`${prefix}${repoPathOf(spec.item)}`);
    if (
        itemPath.startsWith('..') ||
        posix.isAbsolute(itemPath) ||
        itemPath.split('/').includes('.git')
    ) {
        throw new WorkspaceError(`The path ${repoPathOf(spec.item)} is not inside the repository.`);
    }
    const branch = changeBranchOf(spec.item);
    if (!branch.startsWith(LANDED_BRANCH_PREFIX)) {
        throw new WorkspaceError(`Landed only writes on its own branches, not ${branch}.`);
    }
    await git(top, ['check-ref-format', '--branch', branch]);
    if (!(await succeeds(top, ['remote', 'get-url', spec.remote]))) {
        throw new WorkspaceError(
            `${repository.key} has no remote "${spec.remote}" to push ${branch} to.`,
        );
    }
    const checkedOut = await worktreeOfBranch(top, branch);
    if (checkedOut !== null) {
        throw new WorkspaceError(
            `The branch ${branch} is checked out at ${checkedOut}. Switch that folder to another branch, then save again.`,
        );
    }
    reporter.status(`Writing ${repoPathOf(spec.item)} on ${branch}`);
    const { start, base } = await startOf(
        context,
        top,
        { head, name: mainBranch },
        branch,
        spec.remote,
        repository.key,
    );

    const id = (job.testRun?.id ?? job.id).replace(/[^A-Za-z0-9-]/g, '');
    const dir = join(landedHome(), 'item-writes', id);
    await git(top, ['worktree', 'prune']);
    await git(top, ['worktree', 'add', '--detach', '--quiet', dir, start]);
    reporter.log(`Throwaway worktree at ${dir} (${start.slice(0, 7)})`);
    try {
        await assertNoLinkOnPath(dir, itemPath);
        const target = join(dir, ...itemPath.split('/'));
        const removed = spec.files === null;
        if (spec.files === null) {
            await rm(target, { recursive: true, force: true });
            reporter.log(`Removed ${repoPathOf(spec.item)}`);
        } else {
            await writeItemFiles(target, isFolderItem(spec.item), spec.files, (sha256) =>
                context.api.skillBlob(sha256, context.signal),
            );
            reporter.log(
                `Wrote ${repoPathOf(spec.item)}: ${spec.files.length} file${spec.files.length === 1 ? '' : 's'}`,
            );
        }
        await git(dir, ['add', '-A', '--', itemPath]);
        const committed = await commitStaged(dir, itemPath, spec.title);
        reporter.log(
            committed
                ? `Committed "${spec.title}"`
                : `${branch} already has this: nothing to commit`,
        );
        const commit = await git(dir, ['rev-parse', 'HEAD']);
        const ahead = Number(await git(dir, ['rev-list', '--count', `${head}..HEAD`])) || 0;
        const finish = (result: RepoWriteResult): JobOutcome => ({
            kind: 'finish',
            finish: { output: REPO_JOB_DONE_OUTPUT, data: { [REPO_WRITE_DATA]: result } },
        });
        const result = {
            item: spec.item,
            branch,
            removed,
            base,
            commit,
            committed,
            pushed: false,
            pr: null,
        } satisfies RepoWriteResult;
        if (ahead === 0) {
            reporter.log(`${mainBranch} already has this; nothing to push`);
            return finish(result);
        }
        await git(top, ['update-ref', `refs/heads/${branch}`, commit]);
        const repo: RepoWorktree = { repository, worktree: dir, cwd: dir, branch };
        const pushSpec: PushJobSpec = {
            repositories: 'all',
            repositoryKeys: [],
            remote: spec.remote,
            openPr: spec.openPr,
            draft: spec.draft,
            title: spec.title,
            body:
                spec.body ||
                `${spec.title}.\n\n\`${repoPathOf(spec.item)}\`, ${removed ? 'removed' : 'written'} from Landed.`,
            tokenSecret: spec.tokenSecret,
        };
        const way = await prWayOf(context, pushSpec, dir);
        await pushBranch(context, repo, spec.remote);
        if (way.kind === 'none') return finish({ ...result, pushed: true });
        const github = gitHubRepoOf(await git(dir, ['remote', 'get-url', spec.remote]));
        const opened =
            way.kind === 'gh'
                ? await prWithGh(context, repo, github, pushSpec)
                : await prWithApi(context, repo, github, way.api, pushSpec);
        reporter.log(`Pull request ${opened.url}`);
        return finish({
            ...result,
            pushed: true,
            pr: opened.url === '' ? null : { url: opened.url, number: opened.number },
        });
    } finally {
        await git(top, ['worktree', 'remove', '--force', dir]).catch(() =>
            rm(dir, { recursive: true, force: true }),
        );
        await git(top, ['worktree', 'prune']).catch(() => undefined);
    }
}

/** A pull request's state as gh or GitHub names it. */
function stateOf(state: string, merged: boolean): ItemChangeState | null {
    if (merged) return 'merged';
    switch (state.toUpperCase()) {
        case 'OPEN':
            return 'open';
        case 'MERGED':
            return 'merged';
        case 'CLOSED':
            return 'closed';
        default:
            return null;
    }
}

/** `prStatus`: each branch's pull request and its state. */
export async function runPrStatus(context: JobContext, job: WorkerJob): Promise<JobOutcome> {
    const repository = job.project?.repositories[0];
    const spec = job.testRun?.prStatus ?? null;
    if (repository === undefined || spec === null) {
        throw new Error('The job has no branches or repository to read.');
    }
    const { reporter, signal } = context;
    const { top } = await repoPlace(repository);
    reporter.status(`Reading ${spec.branches.length} pull requests of ${repository.key}`);
    const url = await git(top, ['remote', 'get-url', spec.remote]).catch(() => '');
    const github = gitHubRepoOf(url);
    const target = github === null ? [] : ['--repo', `${github.owner}/${github.name}`];
    const useGh = await ghReady(top, signal);
    const token = context.secrets[spec.tokenSecret];
    const api = !useGh && token !== undefined && token !== '' ? new GitHubApi(token, signal) : null;
    const prs: BranchPrStatus[] = [];
    for (const branch of spec.branches) {
        try {
            if (useGh) {
                const viewed = await gh(
                    top,
                    ['pr', 'view', branch, '--json', 'number,url,state', ...target],
                    signal,
                );
                const pr = viewed.ok ? parsedJson(viewed.stdout) : null;
                const number = Number(textOf(pr, 'number'));
                prs.push({
                    branch,
                    state: pr === null ? null : stateOf(textOf(pr, 'state'), false),
                    pr:
                        pr === null
                            ? null
                            : { url: textOf(pr, 'url'), number: number > 0 ? number : null },
                    error: viewed.ok ? null : viewed.stderr.slice(0, 1000) || null,
                });
            } else if (api !== null && github !== null) {
                const base = `/repos/${encodeURIComponent(github.owner)}/${encodeURIComponent(github.name)}/pulls`;
                const head = encodeURIComponent(`${github.owner}:${branch}`);
                const found = listOf(await api.json('GET', `${base}?state=all&head=${head}`))[0];
                const number = Number(textOf(found, 'number'));
                prs.push({
                    branch,
                    state:
                        found === undefined
                            ? null
                            : stateOf(textOf(found, 'state'), textOf(found, 'merged_at') !== ''),
                    pr:
                        found === undefined
                            ? null
                            : {
                                  url: textOf(found, 'html_url'),
                                  number: number > 0 ? number : null,
                              },
                    error: null,
                });
            } else {
                prs.push({
                    branch,
                    state: null,
                    pr: null,
                    error: `gh is not signed in on this worker and it has no secret ${spec.tokenSecret}.`,
                });
            }
        } catch (error) {
            prs.push({
                branch,
                state: null,
                pr: null,
                error: (error instanceof Error ? error.message : String(error)).slice(0, 1000),
            });
        }
        const last = prs[prs.length - 1];
        reporter.log(
            `${branch}: ${last?.state ?? 'unknown'}${last?.pr?.number ? ` (#${last.pr.number})` : ''}`,
        );
    }
    const result: PrStatusResult = { prs };
    return {
        kind: 'finish',
        finish: { output: REPO_JOB_DONE_OUTPUT, data: { [PR_STATUS_DATA]: result } },
    };
}
