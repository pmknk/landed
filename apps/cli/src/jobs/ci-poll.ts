import {
    CI_POLL_OUTPUT,
    MAX_CI_LOG_LINES,
    type CiFailedJob,
    type CiPollResult,
    type CiPollSpec,
    type CiRun,
    type WaitTarget,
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
import { git } from './workspace';

// One look at the GitHub Actions runs a Wait block waits on: a short job, so nothing is held
// between two looks (Landed schedules the next one). For each pushed commit, its runs
// (`gh run list --commit <sha>`, or the REST API with the block's token secret); once every run
// is completed and some failed, their failed jobs and the tail of their logs, secrets masked.

/** The conclusions that are not a failure. */
const OK_CONCLUSIONS = new Set(['success', 'skipped', 'neutral']);

/** The fields `gh run list` is asked for. */
const RUN_FIELDS = 'databaseId,name,workflowName,status,conclusion,url';

/** A run as one look saw it, with its id for its jobs and logs. */
interface SeenRun {
    readonly id: string;
    readonly run: CiRun;
}

/** Whether a run is of a workflow the block waits for (every one when none is named). */
function waitedFor(spec: CiPollSpec, names: readonly string[]): boolean {
    if (spec.workflows.length === 0) return true;
    const wanted = spec.workflows.map((name) => name.trim().toLowerCase());
    return names.some((name) => wanted.includes(name.trim().toLowerCase()));
}

/** Where `gh` and git run for a target: its repository's worktree, or the ticket's folder. */
function cwdOf(context: JobContext, target: WaitTarget): string {
    const repo = context.workspace.repos.find(({ repository }) => repository.key === target.repo);
    return repo?.worktree ?? context.workspace.cwd;
}

/**
 * The GitHub repository of a target: as recorded when it was pushed, else read from its
 * remote in the worktree; null when it is not on GitHub. A recorded one needs no worktree, so
 * any worker with `gh` or the token secret can look.
 */
async function gitHubOf(context: JobContext, target: WaitTarget): Promise<GitHubRepo | null> {
    if (target.github !== null) return target.github;
    const url = await git(cwdOf(context, target), ['remote', 'get-url', target.remote]).catch(
        () => '',
    );
    return gitHubRepoOf(url);
}

/** The last `lines` lines of a text. */
function tail(text: string, lines: number): string[] {
    return text
        .split(/\r?\n/)
        .filter((line) => line.trim() !== '')
        .slice(-lines);
}

/** Looks with `gh`. */
async function pollWithGh(
    context: JobContext,
    spec: CiPollSpec,
): Promise<{
    runs: SeenRun[];
    details: (seen: SeenRun[], target: WaitTarget) => Promise<Details>;
}> {
    const runs: SeenRun[] = [];
    const call = async (target: WaitTarget, args: readonly string[]) => {
        const github = await gitHubOf(context, target);
        const repoArgs = github === null ? [] : ['--repo', `${github.owner}/${github.name}`];
        const result = await gh(cwdOf(context, target), [...args, ...repoArgs], context.signal);
        if (!result.ok)
            throw new Error(
                `gh ${args.slice(0, 2).join(' ')} failed for ${target.repo}: ${result.stderr}`,
            );
        return result.stdout;
    };
    for (const target of spec.targets) {
        context.reporter.log(`${target.repo}: gh run list --commit ${target.sha.slice(0, 7)}`);
        const listed = parsedJson(
            await call(target, [
                'run',
                'list',
                '--commit',
                target.sha,
                '--json',
                RUN_FIELDS,
                '--limit',
                '100',
            ]),
        );
        for (const run of listOf(listed)) {
            const name = textOf(run, 'workflowName') || textOf(run, 'name');
            if (!waitedFor(spec, [textOf(run, 'workflowName'), textOf(run, 'name')])) continue;
            runs.push({
                id: textOf(run, 'databaseId'),
                run: {
                    repo: target.repo,
                    name,
                    url: textOf(run, 'url'),
                    status: textOf(run, 'status').toLowerCase(),
                    conclusion: textOf(run, 'conclusion').toLowerCase() || null,
                },
            });
        }
    }
    const details = async (seen: SeenRun[], target: WaitTarget): Promise<Details> => {
        const jobs: CiFailedJob[] = [];
        const log: string[] = [];
        for (const { id, run } of seen) {
            const viewed = parsedJson(await call(target, ['run', 'view', id, '--json', 'jobs']));
            for (const job of listOf(viewed, 'jobs')) {
                const conclusion = textOf(job, 'conclusion').toLowerCase();
                if (conclusion === '' || OK_CONCLUSIONS.has(conclusion)) continue;
                jobs.push({
                    repo: run.repo,
                    workflow: run.name,
                    job: textOf(job, 'name'),
                    url: textOf(job, 'url') || run.url,
                });
            }
            const failed = await call(target, ['run', 'view', id, '--log-failed']).catch(
                (error: unknown) => (error instanceof Error ? error.message : String(error)),
            );
            log.push(`=== ${run.repo} · ${run.name} ===`, ...tail(failed, MAX_CI_LOG_LINES));
        }
        return { jobs, log };
    };
    return { runs, details };
}

/** The failed jobs and log lines of a repository's failed runs. */
interface Details {
    readonly jobs: CiFailedJob[];
    readonly log: string[];
}

/** Looks with GitHub's REST API. */
async function pollWithApi(
    context: JobContext,
    spec: CiPollSpec,
    api: GitHubApi,
): Promise<{
    runs: SeenRun[];
    details: (seen: SeenRun[], target: WaitTarget) => Promise<Details>;
}> {
    const runs: SeenRun[] = [];
    const bases = new Map<string, string>();
    for (const target of spec.targets) {
        const github = await gitHubOf(context, target);
        if (github === null) {
            throw new Error(
                `The remote "${target.remote}" of ${target.repo} is not a GitHub repository.`,
            );
        }
        const base = `/repos/${encodeURIComponent(github.owner)}/${encodeURIComponent(github.name)}/actions`;
        bases.set(target.repo, base);
        context.reporter.log(`${target.repo}: the GitHub API's runs of ${target.sha.slice(0, 7)}`);
        const listed = await api.json('GET', `${base}/runs?head_sha=${target.sha}&per_page=100`);
        for (const run of listOf(listed, 'workflow_runs')) {
            const name = textOf(run, 'name');
            if (!waitedFor(spec, [name])) continue;
            runs.push({
                id: textOf(run, 'id'),
                run: {
                    repo: target.repo,
                    name,
                    url: textOf(run, 'html_url'),
                    status: textOf(run, 'status').toLowerCase(),
                    conclusion: textOf(run, 'conclusion').toLowerCase() || null,
                },
            });
        }
    }
    const details = async (seen: SeenRun[], target: WaitTarget): Promise<Details> => {
        const base = bases.get(target.repo) ?? '';
        const jobs: CiFailedJob[] = [];
        const log: string[] = [];
        for (const { id, run } of seen) {
            const listed = await api.json('GET', `${base}/runs/${id}/jobs?per_page=100`);
            for (const job of listOf(listed, 'jobs')) {
                const conclusion = textOf(job, 'conclusion').toLowerCase();
                if (conclusion === '' || OK_CONCLUSIONS.has(conclusion)) continue;
                const name = textOf(job, 'name');
                jobs.push({
                    repo: run.repo,
                    workflow: run.name,
                    job: name,
                    url: textOf(job, 'html_url') || run.url,
                });
                const text = await api
                    .text(`${base}/jobs/${textOf(job, 'id')}/logs`)
                    .catch((error: unknown) =>
                        error instanceof Error ? error.message : String(error),
                    );
                log.push(
                    `=== ${run.repo} · ${run.name} · ${name} ===`,
                    ...tail(text, MAX_CI_LOG_LINES),
                );
            }
        }
        return { jobs, log };
    };
    return { runs, details };
}

/** Runs one CI look: the runs of each pushed commit, and once all ended, what failed. */
export async function runCiPollJob(context: JobContext, job: WorkerJob): Promise<JobOutcome> {
    const spec = job.ciPoll;
    if (spec === null) throw new Error('The job has no CI targets.');
    context.reporter.status('Looking at CI');
    const cwd = context.workspace.cwd;
    let look;
    if (await ghReady(cwd, context.signal)) {
        look = await pollWithGh(context, spec);
    } else {
        const token = context.secrets[spec.tokenSecret];
        if (token === undefined || token === '') {
            throw new Error(
                `gh is not installed or not signed in on this worker, and it has no secret ${spec.tokenSecret}. Sign in with gh auth login, or add the secret, to wait for CI.`,
            );
        }
        look = await pollWithApi(context, spec, new GitHubApi(token, context.signal));
    }
    const { runs, details } = look;
    const done = runs.filter(({ run }) => run.status === 'completed').length;
    context.reporter.log(`${done} of ${runs.length} runs done`);
    const result: CiPollResult = { runs: runs.map(({ run }) => run), failedJobs: [], log: '' };
    const allDone = runs.length > 0 && done === runs.length;
    const failed = runs.filter(({ run }) => !OK_CONCLUSIONS.has(run.conclusion ?? ''));
    if (allDone && failed.length > 0) {
        const jobs: CiFailedJob[] = [];
        const log: string[] = [];
        for (const target of spec.targets) {
            const mine = failed.filter(({ run }) => run.repo === target.repo);
            if (mine.length === 0) continue;
            const found = await details(mine, target);
            jobs.push(...found.jobs);
            log.push(...found.log);
        }
        result.failedJobs = jobs;
        result.log = context.mask(log.slice(-MAX_CI_LOG_LINES).join('\n'));
    }
    return {
        kind: 'finish',
        finish: { output: CI_POLL_OUTPUT, data: result },
    };
}
