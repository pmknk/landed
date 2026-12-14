import {
    LIGHT_JOB_KINDS,
    type JobNeeds,
    type JobRepository as JobRepositorySpec,
    type WorkerJob,
} from '@landed/contracts';
import type { Job } from '../../domain/job/job.aggregate';
import type { JobRepository } from '../../domain/ports/job.repository';
import type { Repositories, RunRepository } from '../../domain/ports/repositories';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import type { RunWorker, Workers } from '../../domain/ports/workers';
import { onChatOf } from '../chat/chat-jobs';
import { advance, type EngineDeps } from '../engine/carry-out';
import { onTestRunOf } from '../test-runs/test-run-jobs';
import type { CallingWorker } from './worker-job-access';

/** How many queued jobs one claim looks at. */
const CLAIM_CANDIDATES = 20;

/**
 * How long a job that needs repositories waits for the first suitable worker in the stable
 * order (oldest worker first) before any other suitable worker may take it, in milliseconds: a
 * worker runs one job at a time, so the first one may be busy.
 */
const PREFERRED_WORKER_MS = 10_000;

/** Whether a worker has what a job needs: a folder of each repository, each secret, GitHub. */
export function workerHas(
    worker: RunWorker,
    needs: JobNeeds,
    repositories: readonly RunRepository[],
): boolean {
    const hasFolderOf = (key: string): boolean =>
        repositories
            .find((repository) => repository.key === key)
            ?.locations.some(({ workerId }) => workerId === worker.id) ?? false;
    return (
        needs.repos.every(hasFolderOf) &&
        needs.secrets.every((name) => worker.secretNames.includes(name)) &&
        (needs.github === null ||
            needs.github === '' ||
            worker.githubCli ||
            worker.secretNames.includes(needs.github))
    );
}

/** The online workers that have what a job needs, in the stable order the list has. */
export function suitableWorkers(
    workers: readonly RunWorker[],
    needs: JobNeeds,
    repositories: readonly RunRepository[],
): RunWorker[] {
    return workers.filter((worker) => worker.online && workerHas(worker, needs, repositories));
}

/**
 * The worker a job that pins its ticket goes to first: the first suitable one that also has a
 * folder of each of the ticket's repositories (so its later steps find theirs there), else the
 * first suitable one.
 */
export function preferredWorker(
    workers: readonly RunWorker[],
    needs: JobNeeds,
    ticketRepos: readonly string[],
    repositories: readonly RunRepository[],
): RunWorker | undefined {
    const suitable = suitableWorkers(workers, needs, repositories);
    const all = { ...needs, repos: [...new Set([...needs.repos, ...ticketRepos])] };
    // A job that uses servers from workers, or runs a machine's agent file, goes first to a
    // worker whose Claude Code has them.
    const withServers = suitable.filter(
        (worker) => hasMcpServers(worker, needs) && hasMachineAgents(worker, needs),
    );
    const pool = withServers.length > 0 ? withServers : suitable;
    return pool.find((worker) => workerHas(worker, all, repositories)) ?? pool[0];
}

/** Whether the worker's Claude Code has every server from workers the job uses. */
export function hasMcpServers(worker: RunWorker, needs: JobNeeds): boolean {
    const names = worker.mcpServerNames ?? [];
    return (needs.mcpServers ?? []).every((name) => names.includes(name));
}

/** Whether the worker's machine scan listed every machine agent the job runs. */
export function hasMachineAgents(worker: RunWorker, needs: JobNeeds): boolean {
    const names = worker.machineAgentNames ?? [];
    return (needs.machineAgents ?? []).every((name) => names.includes(name));
}

/** The job's repositories with their folders on the worker, the first one primary. */
function reposOn(
    workerId: string,
    keys: readonly string[],
    repositories: readonly RunRepository[],
): { repos: JobRepositorySpec[]; missing: string[] } {
    const repos: JobRepositorySpec[] = [];
    const missing: string[] = [];
    for (const key of keys) {
        const repository = repositories.find((one) => one.key === key);
        const folder = repository?.locations.find((one) => one.workerId === workerId)?.folder;
        if (repository === undefined || folder === undefined) {
            missing.push(key);
            continue;
        }
        repos.push({
            key,
            name: repository.name,
            folder,
            mainBranch: repository.mainBranch,
            primary: repos.length === 0,
            remoteUrl: repository.remoteUrl,
            useMcpJson: repository.useMcpJson,
        });
    }
    return { repos, missing };
}

/** The message of a pinned ticket's job whose repositories have no folder on its worker. */
export function noFolderMessage(missing: readonly string[], workerName: string): string {
    const verb = missing.length === 1 ? 'has' : 'have';
    return `${missing.join(', ')} ${verb} no folder on ${workerName}; add a location in Repositories.`;
}

/**
 * A worker asks for work: its oldest job it may take, now running, or null when it has none.
 * It may take a job for it (a test run's, or a job of a ticket pinned to it) and a job for no
 * worker whose needs it has: a folder of each repository, each secret by name, and `gh` or the
 * token secret for GitHub. A job that needs repositories goes first to the first suitable
 * online worker in a stable order (oldest first) that also has all of its ticket's
 * repositories (`preferredWorker`), and to any suitable one once it waited
 * `PREFERRED_WORKER_MS`. The ticket of a job that needs repositories is pinned to the worker
 * that claims it; a pinned ticket's job whose repository has no folder on its worker fails
 * with a message that names both. The job's repositories get their folders on the worker.
 * Its ticket goes from waiting on a worker to running; a test run's job starts its test run.
 * A job whose agent uses servers from workers likewise goes first to a worker whose Claude Code
 * has them all (`needs.mcpServers`), and a job that runs a machine's agent file to a worker
 * whose machine scan listed it (`needs.machineAgents`); a worker without them that claims it
 * fails it clearly.
 * With `childRunId`, only that child run's jobs (an agent waits on it, as a tool call).
 */
export class ClaimJob {
    constructor(
        private readonly deps: EngineDeps & {
            transaction: RunTransaction;
            jobs: JobRepository;
            tickets: TicketRepository;
            repositories: Repositories;
            workers: Workers;
        },
    ) {}

    async execute(input: {
        worker: CallingWorker;
        childRunId?: string | undefined;
        /** Only light jobs (`LIGHT_JOB_KINDS`): the worker runs them beside its one job. */
        lightOnly?: boolean | undefined;
    }): Promise<WorkerJob | null> {
        const { workspaceId, workerId } = input.worker;
        const [repositories, workers] = await Promise.all([
            this.deps.repositories.list(workspaceId),
            this.deps.workers.list(workspaceId),
        ]);
        const me = workers.find(({ id }) => id === workerId);
        if (me === undefined) return null;
        const repoKeys = repositories
            .filter(({ locations }) => locations.some((one) => one.workerId === workerId))
            .map(({ key }) => key);
        const candidates = await this.deps.jobs.listClaimable(
            {
                workerId,
                workspaceId,
                repoKeys,
                secretNames: me.secretNames,
                githubCli: me.githubCli,
            },
            CLAIM_CANDIDATES,
            input.childRunId,
            input.lightOnly === true ? LIGHT_JOB_KINDS : undefined,
        );
        const now = this.deps.clock.now().getTime();
        for (const candidate of candidates) {
            const usesWorkerServers =
                (candidate.needs.mcpServers ?? []).length > 0 ||
                (candidate.needs.machineAgents ?? []).length > 0;
            if (
                candidate.workerId === null &&
                (candidate.needs.repos.length > 0 || usesWorkerServers)
            ) {
                const waited = now - candidate.createdAt.getTime() >= PREFERRED_WORKER_MS;
                if (!waited) {
                    const ticket = await this.deps.tickets.get(workspaceId, candidate.ticketId);
                    const first = preferredWorker(
                        workers,
                        candidate.needs,
                        ticket?.repos ?? [],
                        repositories,
                    );
                    if (first !== undefined && first.id !== workerId) continue;
                }
            }
            const payload = await this.claim(candidate, me, repositories);
            if (payload !== null) return payload;
        }
        return null;
    }

    /** Claims one job under its ticket's lock, if it is still queued and may go to `me`. */
    private claim(
        candidate: Job,
        me: RunWorker,
        repositories: readonly RunRepository[],
    ): Promise<WorkerJob | null> {
        return this.deps.transaction.runLocked(`ticket:${candidate.ticketId}`, async (scope) => {
            const job = await scope.jobs.get(candidate.id);
            if (job === null || job.state !== 'queued') return null;
            if (job.workerId !== null && job.workerId !== me.id) return null;
            const now = this.deps.clock.now();
            const ticket = await scope.tickets.get(job.workspaceId, job.ticketId);
            let payload = job.payload;
            const keys = job.needs.repos;
            if (keys.length > 0) {
                if (ticket !== null && ticket.workerId !== null && ticket.workerId !== me.id) {
                    return null;
                }
                const { repos, missing } = reposOn(me.id, keys, repositories);
                if (missing.length > 0) {
                    job.fail(now);
                    await scope.jobs.save(job);
                    if (ticket !== null) {
                        await advance(
                            scope,
                            ticket,
                            {
                                type: 'jobFailed',
                                runId: job.runId,
                                error: noFolderMessage(missing, me.name),
                                costUsd: null,
                                turns: null,
                            },
                            this.deps,
                        );
                    }
                    return null;
                }
                payload = {
                    ...payload,
                    project:
                        payload.project === null
                            ? null
                            : { ...payload.project, repositories: repos },
                };
                // The ticket is pinned to the worker of its first job that needs a repository.
                ticket?.pin(me.id, now);
            }
            job.claim(now, me.id, payload);
            await scope.jobs.save(job);
            if (await onTestRunOf(scope, job, (testRun) => testRun.start(now))) {
                return job.payload;
            }
            if (await onChatOf(scope, job, (message) => message.start())) return job.payload;
            if (ticket !== null) {
                await advance(scope, ticket, { type: 'jobClaimed', runId: job.runId }, this.deps);
            }
            return job.payload;
        });
    }
}
