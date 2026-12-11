import {
    FAILED_OUTPUT_KEY,
    PUSH_NOTHING_KEY,
    PUSH_PUSHED_KEY,
    type OutputData,
    type PushedBranch,
    type PushJobSpec,
    type WorkerJob,
} from '@landed/contracts';
import {
    GitHubApi,
    gh,
    ghReady,
    gitHubRepoOf,
    listOf,
    parsedJson,
    textOf,
    type GitHubRepo,
} from './github';
import type { JobContext, JobOutcome } from './job-context';
import { git, succeeds, type RepoWorktree } from './workspace';

// "Push & PR": the only place Landed pushes. Per repository it commits what is uncommitted on
// the ticket's branch, pushes that branch alone — `git push <remote>
// landed/<KEY>-<n>:landed/<KEY>-<n>`, never forced, never another branch, no tags — and opens
// or updates its pull request against the repository's main branch, with `gh` when it is
// signed in, else GitHub's REST API with the block's token secret.

/** A failure of one repository, reported on the Failed output with its key. */
export class PushFailure extends Error {
    override readonly name = 'PushFailure';

    constructor(
        readonly repo: string,
        message: string,
    ) {
        super(message);
    }
}

/** How the pull requests are made: `gh`, the REST API, or not at all. */
export type PrWay =
    | { readonly kind: 'gh' }
    | { readonly kind: 'api'; readonly api: GitHubApi }
    | { readonly kind: 'none' };

/** The repositories the block pushes: picked, all, or those with work on the ticket's branch. */
async function reposToPush(
    context: JobContext,
    spec: PushJobSpec,
): Promise<readonly RepoWorktree[]> {
    const repos = context.workspace.repos;
    if (spec.repositories === 'picked') {
        const unknown = spec.repositoryKeys.filter(
            (key) => !repos.some(({ repository }) => repository.key === key),
        );
        if (unknown.length > 0) {
            const named = unknown.map((key) => `"${key}"`).join(', ');
            throw new PushFailure(
                unknown[0] ?? '',
                `The block names ${unknown.length === 1 ? 'the repository' : 'the repositories'} ${named}, which the ticket has no worktree of.`,
            );
        }
        return repos.filter(({ repository }) => spec.repositoryKeys.includes(repository.key));
    }
    if (spec.repositories === 'all') return repos;
    const changed: RepoWorktree[] = [];
    for (const repo of repos) {
        if ((await isDirty(repo)) || (await aheadOfMain(repo)) > 0) changed.push(repo);
    }
    return changed;
}

async function isDirty(repo: RepoWorktree): Promise<boolean> {
    return (await git(repo.worktree, ['status', '--porcelain'])) !== '';
}

async function aheadOfMain(repo: RepoWorktree): Promise<number> {
    const counted = await git(repo.worktree, [
        'rev-list',
        '--count',
        `${repo.repository.mainBranch}..HEAD`,
    ]);
    return Number(counted) || 0;
}

/** Commits everything uncommitted as `<KEY>-<n>: <title>`; Landed's name when git has none. */
async function commitChanges(context: JobContext, repo: RepoWorktree, message: string) {
    if (!(await isDirty(repo))) return;
    const key = repo.repository.key;
    await git(repo.worktree, ['add', '--all']);
    const named = (await git(repo.worktree, ['config', 'user.email']).catch(() => '')) !== '';
    const identity = named ? [] : ['-c', 'user.name=Landed', '-c', 'user.email=landed@localhost'];
    await git(repo.worktree, [...identity, 'commit', '--no-verify', '--quiet', '-m', message]);
    context.reporter.log(`${key}: committed the uncommitted changes — "${message}"`);
}

/**
 * Pushes the ticket's branch to the remote. A remote branch with commits the worktree does not
 * have fails, as never forced: someone pushed there, and their work would be lost.
 */
export async function pushBranch(
    context: JobContext,
    repo: RepoWorktree,
    remote: string,
): Promise<string> {
    const { key } = repo.repository;
    const branch = repo.branch;
    if (!(await succeeds(repo.worktree, ['remote', 'get-url', remote]))) {
        throw new PushFailure(
            key,
            `${key} has no remote "${remote}". Add it, or set the block's remote.`,
        );
    }
    const head = await git(repo.worktree, ['rev-parse', 'HEAD']);
    const listed = await git(repo.worktree, ['ls-remote', remote, `refs/heads/${branch}`]);
    const remoteSha = listed.split(/\s+/)[0] ?? '';
    if (remoteSha !== '' && remoteSha !== head) {
        await git(repo.worktree, ['fetch', '--quiet', '--no-tags', remote, `refs/heads/${branch}`]);
        const behind = !(await succeeds(repo.worktree, [
            'merge-base',
            '--is-ancestor',
            remoteSha,
            head,
        ]));
        if (behind) {
            throw new PushFailure(
                key,
                `${branch} on ${remote} of ${key} has commits this ticket's branch does not have (it diverged). Landed never force-pushes: merge ${remote}/${branch} into the ticket's branch, or remove the remote branch, then retry.`,
            );
        }
    }
    if (remoteSha === head) {
        context.reporter.log(`${key}: ${branch} on ${remote} is already at ${head.slice(0, 7)}`);
        return head;
    }
    const refspec = `${branch}:${branch}`;
    context.reporter.log(`${key}: git push ${remote} ${refspec}`);
    await git(repo.worktree, [
        'push',
        '--porcelain',
        '--no-follow-tags',
        '--recurse-submodules=no',
        remote,
        `refs/heads/${branch}:refs/heads/${branch}`,
    ]);
    context.reporter.log(`${key}: pushed ${branch} at ${head.slice(0, 7)} to ${remote}`);
    return head;
}

/** A pull request's number from its URL (`…/pull/12`). */
function numberOfUrl(url: string): number | null {
    const number = Number(/\/pull\/(\d+)/.exec(url)?.[1] ?? NaN);
    return Number.isInteger(number) && number > 0 ? number : null;
}

/** Opens the branch's pull request, or updates its title and body, with `gh`. */
export async function prWithGh(
    context: JobContext,
    repo: RepoWorktree,
    github: GitHubRepo | null,
    spec: PushJobSpec,
): Promise<{ url: string; number: number | null }> {
    const { key, mainBranch } = repo.repository;
    const target = github === null ? [] : ['--repo', `${github.owner}/${github.name}`];
    const call = (args: readonly string[]) =>
        gh(repo.worktree, [...args, ...target], context.signal);
    const viewed = await call(['pr', 'view', repo.branch, '--json', 'number,url,state']);
    const open = viewed.ok ? parsedJson(viewed.stdout) : null;
    if (textOf(open, 'state') === 'OPEN') {
        const number = Number(textOf(open, 'number'));
        context.reporter.log(`${key}: gh pr edit ${number}`);
        const edited = await call([
            'pr',
            'edit',
            String(number),
            '--title',
            spec.title,
            '--body',
            spec.body,
        ]);
        if (!edited.ok)
            throw new PushFailure(key, `gh pr edit failed for ${key}: ${edited.stderr}`);
        return { url: textOf(open, 'url'), number };
    }
    context.reporter.log(`${key}: gh pr create --base ${mainBranch} --head ${repo.branch}`);
    const created = await call([
        'pr',
        'create',
        '--base',
        mainBranch,
        '--head',
        repo.branch,
        '--title',
        spec.title,
        '--body',
        spec.body,
        ...(spec.draft ? ['--draft'] : []),
    ]);
    if (!created.ok)
        throw new PushFailure(key, `gh pr create failed for ${key}: ${created.stderr}`);
    const url =
        created.stdout
            .split('\n')
            .reverse()
            .find((line) => line.startsWith('http')) ?? '';
    return { url, number: numberOfUrl(url) };
}

/** Opens the branch's pull request, or updates it, with GitHub's REST API. */
export async function prWithApi(
    context: JobContext,
    repo: RepoWorktree,
    github: GitHubRepo | null,
    api: GitHubApi,
    spec: PushJobSpec,
): Promise<{ url: string; number: number | null }> {
    const { key, mainBranch } = repo.repository;
    if (github === null) {
        throw new PushFailure(
            key,
            `The remote "${spec.remote}" of ${key} is not a GitHub repository, so no pull request can be opened.`,
        );
    }
    const base = `/repos/${encodeURIComponent(github.owner)}/${encodeURIComponent(github.name)}/pulls`;
    const head = encodeURIComponent(`${github.owner}:${repo.branch}`);
    const found = listOf(await api.json('GET', `${base}?state=open&head=${head}`))[0];
    if (found !== undefined) {
        const number = Number(textOf(found, 'number'));
        context.reporter.log(`${key}: updating pull request #${number} through the GitHub API`);
        await api.json('PATCH', `${base}/${number}`, { title: spec.title, body: spec.body });
        return { url: textOf(found, 'html_url'), number };
    }
    context.reporter.log(
        `${key}: opening a pull request into ${mainBranch} through the GitHub API`,
    );
    const made = await api.json('POST', base, {
        title: spec.title,
        body: spec.body,
        head: repo.branch,
        base: mainBranch,
        draft: spec.draft,
    });
    const number = Number(textOf(made, 'number'));
    return { url: textOf(made, 'html_url'), number: number > 0 ? number : null };
}

/** How pull requests are made on this worker; a `PushFailure` when there is no way. */
export async function prWayOf(context: JobContext, spec: PushJobSpec, cwd: string): Promise<PrWay> {
    if (!spec.openPr) return { kind: 'none' };
    if (await ghReady(cwd, context.signal)) {
        context.reporter.log('Using gh, which is signed in to GitHub');
        return { kind: 'gh' };
    }
    const token = context.secrets[spec.tokenSecret];
    if (token === undefined || token === '') {
        throw new PushFailure(
            '',
            `gh is not installed or not signed in on this worker, and it has no secret ${spec.tokenSecret}. Sign in with gh auth login, or add the secret, to open pull requests.`,
        );
    }
    context.reporter.log(
        `gh cannot be used; using the GitHub API with the secret ${spec.tokenSecret}`,
    );
    return { kind: 'api', api: new GitHubApi(token, context.signal) };
}

/** Runs a Push & PR job: commit, push and open or update each repository's pull request. */
export async function runPushJob(context: JobContext, job: WorkerJob): Promise<JobOutcome> {
    const spec = job.push;
    if (spec === null) throw new Error('The job has no push settings.');
    const finish = (output: string, data: OutputData): JobOutcome => ({
        kind: 'finish',
        finish: { output, data },
    });
    const message = `${job.ticket.key}: ${job.ticket.title}`.slice(0, 300);
    const prs: PushedBranch[] = [];
    try {
        context.reporter.status('Pushing');
        const repos = await reposToPush(context, spec);
        for (const repo of repos) await commitChanges(context, repo, message);
        const ready: RepoWorktree[] = [];
        for (const repo of repos) {
            if ((await aheadOfMain(repo)) > 0) ready.push(repo);
            else context.reporter.log(`${repo.repository.key}: nothing on ${repo.branch} to push`);
        }
        if (ready.length === 0) {
            context.reporter.log('Nothing to push: no repository has work on the ticket branch.');
            return finish(PUSH_NOTHING_KEY, {});
        }
        const way = await prWayOf(context, spec, ready[0]?.worktree ?? context.workspace.cwd);
        for (const repo of ready) {
            const headSha = await pushBranch(context, repo, spec.remote);
            const url = await git(repo.worktree, ['remote', 'get-url', spec.remote]);
            const github = gitHubRepoOf(url);
            const pr =
                way.kind === 'gh'
                    ? await prWithGh(context, repo, github, spec)
                    : way.kind === 'api'
                      ? await prWithApi(context, repo, github, way.api, spec)
                      : null;
            if (pr !== null) context.reporter.log(`${repo.repository.key}: pull request ${pr.url}`);
            prs.push({
                repo: repo.repository.key,
                branch: repo.branch,
                headSha,
                remote: spec.remote,
                url: pr === null || pr.url === '' ? null : pr.url,
                number: pr?.number ?? null,
                github: github === null ? null : { owner: github.owner, name: github.name },
            });
        }
        return finish(PUSH_PUSHED_KEY, {
            prs,
            branches: prs.map(({ repo, branch, remote }) => ({ repo, branch, remote })),
        });
    } catch (error) {
        if (context.signal.aborted) throw error;
        const text = error instanceof Error ? error.message : String(error);
        const repo = error instanceof PushFailure && error.repo !== '' ? error.repo : null;
        context.reporter.log(`✗ ${text}`);
        return finish(FAILED_OUTPUT_KEY, { error: text, repo });
    }
}
