import {
    CHILD_RUN_NODE_ID,
    childRunGraphOf,
    FAILED_OUTPUT_KEY,
    StartChildRunInput,
    TicketId,
    TicketStatus,
    type ChildRunStarted,
    type ChildRunState,
    type TicketLibrary,
} from '@landed/contracts';
import type { JobRepository } from '../../domain/ports/job.repository';
import type { Library } from '../../domain/ports/library';
import type { RunScope, RunTransaction } from '../../domain/ports/run-transaction';
import { ChildRunNotFound, JobOver } from '../../domain/run.errors';
import { Ticket } from '../../domain/ticket/ticket.aggregate';
import { advance, type EngineDeps } from '../engine/carry-out';
import { libraryUsedBy } from '../tickets/create-ticket.use-case';
import { jobOfWorker, type CallingWorker } from '../worker-jobs/worker-job-access';

type Deps = EngineDeps & { transaction: RunTransaction; jobs: JobRepository; library: Library };

/** The name a child run's ticket is kept under when its parent is a test run. */
const TEST_PROJECT_KEY = 'TEST';

/**
 * An agent called a sub-pipeline as a tool: Landed runs it as a child run of the agent's ticket
 * (a hidden ticket on the parent's branch), with the inputs the agent passed, and answers with
 * its id and how long the agent may wait. The worker then claims its jobs and polls it. A block
 * the agent was not given as a tool, or one that is not a sub-pipeline, is `ChildRunNotFound`.
 */
export class StartChildRun {
    constructor(private readonly deps: Deps) {}

    async execute(input: {
        worker: CallingWorker;
        jobId: string;
        child: StartChildRunInput;
    }): Promise<ChildRunStarted> {
        const child = StartChildRunInput.parse(input.child);
        const job = await jobOfWorker(this.deps.jobs, input.worker, input.jobId);
        if (job.over) throw new JobOver();
        const payload = job.payload;
        const block = payload.agent?.tools.find(({ block }) => block.id === child.blockId)?.block;
        if (block === undefined || block.kind !== 'subpipeline') throw new ChildRunNotFound();
        const id = this.deps.ids.next();
        const reposOfPayload = (payload.project?.repositories ?? []).map(({ key }) => key);
        await this.deps.transaction.runLocked(`ticket:${id}`, async (scope) => {
            const parent = await scope.tickets.get(job.workspaceId, job.ticketId);
            const library = parent?.library ?? (await this.libraryOfTest(scope, job.ticketId));
            const graph = childRunGraphOf({
                blockId: block.id,
                outputKeys: block.outputs.map(({ key }) => key),
                inputs: child.inputs,
            });
            const ticket = Ticket.create({
                kind: 'child',
                parent: {
                    jobId: job.id,
                    ticketId: job.ticketId,
                    key: payload.ticket.key,
                    branch: payload.branch,
                    blockId: block.id,
                },
                id,
                workspaceId: job.workspaceId,
                projectId: parent?.projectId ?? payload.project?.id ?? job.ticketId,
                projectKey: parent?.projectKey ?? TEST_PROJECT_KEY,
                number: 0,
                title: block.name,
                description: '',
                createdBy: parent?.createdBy ?? job.ticketId,
                createdByName: parent?.createdByName ?? 'Test run',
                workerId: job.workerId,
                repositories:
                    parent?.repositories ??
                    (payload.project?.repositories ?? []).map(
                        ({ key, name, mainBranch, remoteUrl }) => ({
                            key,
                            name,
                            mainBranch,
                            remoteUrl,
                        }),
                    ),
                defaultRepos: parent?.defaultRepos ?? reposOfPayload,
                repos: parent?.repos ?? reposOfPayload,
                pipelineVersion: 0,
                // What it spends counts on its parent's job, which is checked as one.
                budgetUsd: null,
                pinAgents: parent?.pinAgents ?? false,
                graph,
                library: libraryUsedBy(graph, {
                    ...library,
                    blocks: library.blocks.some(({ id: blockId }) => blockId === block.id)
                        ? library.blocks
                        : [...library.blocks, block],
                }),
                createdAt: this.deps.clock.now(),
            });
            await scope.tickets.add(ticket);
            await advance(scope, ticket, { type: 'start' }, this.deps);
        });
        return { id, timeoutSeconds: block.toolTimeoutSeconds };
    }

    /** A test run's library: the workspace's, as the person who started it sees it. */
    private async libraryOfTest(scope: RunScope, testRunId: string): Promise<TicketLibrary> {
        const testRun = await scope.testRuns.get(testRunId);
        if (testRun === null)
            return {
                agents: [],
                skills: [],
                blocks: [],
                instructions: [],
                mcpServers: [],
                workerMcpServers: [],
                repoKeys: {},
            };
        return this.deps.library.contentsOf(testRun.createdBy, testRun.workspaceId);
    }
}

/** The worker's child run with this id: one a job of the worker started. */
async function childOfWorker(
    scope: RunScope,
    worker: CallingWorker,
    childRunId: string,
): Promise<Ticket> {
    if (!TicketId.safeParse(childRunId).success) throw new ChildRunNotFound();
    const ticket = await scope.tickets.get(worker.workspaceId, childRunId);
    if (ticket === null || ticket.kind !== 'child' || ticket.workerId !== worker.workerId) {
        throw new ChildRunNotFound();
    }
    return ticket;
}

/** Where a child run is, as the agent's tool call sees it. */
export function childRunStateOf(ticket: Ticket): ChildRunState {
    const status = ticket.run.status;
    const base = { id: ticket.id, output: null, label: null, data: null, error: null };
    if (status === TicketStatus.enum.stuck || status === TicketStatus.enum.stopped) {
        return {
            ...base,
            state: 'failed',
            error:
                ticket.run.reason?.message ??
                (status === TicketStatus.enum.stopped
                    ? 'The sub-pipeline was stopped.'
                    : 'The sub-pipeline got stuck.'),
        };
    }
    if (status !== TicketStatus.enum.done) return { ...base, state: 'running' };
    const run = ticket.run.runs.filter(({ nodeId }) => nodeId === CHILD_RUN_NODE_ID).at(-1);
    const output = run?.output ?? null;
    if (output === null || output === FAILED_OUTPUT_KEY) {
        const error = run?.data?.['error'];
        return {
            ...base,
            state: 'failed',
            error: typeof error === 'string' ? error : 'The sub-pipeline failed.',
        };
    }
    const block = ticket.library.blocks.find(({ id }) => id === ticket.parent?.blockId);
    return {
        ...base,
        state: 'finished',
        output,
        label: block?.outputs.find(({ key }) => key === output)?.label ?? output,
        data: run?.data ?? {},
    };
}

/** `GET /worker-api/child-runs/:id`: where the child run is. */
export class GetChildRun {
    constructor(private readonly deps: { transaction: RunTransaction }) {}

    execute(input: { worker: CallingWorker; childRunId: string }): Promise<ChildRunState> {
        return this.deps.transaction.runLocked(`ticket:${input.childRunId}`, async (scope) =>
            childRunStateOf(await childOfWorker(scope, input.worker, input.childRunId)),
        );
    }
}

/** `POST /worker-api/child-runs/:id/stop`: the agent gave up waiting; its jobs are cancelled. */
export class StopChildRun {
    constructor(private readonly deps: Deps) {}

    execute(input: { worker: CallingWorker; childRunId: string }): Promise<ChildRunState> {
        return this.deps.transaction.runLocked(`ticket:${input.childRunId}`, async (scope) => {
            const ticket = await childOfWorker(scope, input.worker, input.childRunId);
            if (!ticket.finished) {
                await advance(scope, ticket, { type: 'stop', by: 'Time limit' }, this.deps);
            }
            return childRunStateOf(ticket);
        });
    }
}
