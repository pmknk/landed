import {
    CreateSubTicketsInput,
    MAX_SUB_TICKET_DEPTH,
    MAX_SUB_TICKETS_PER_CALL,
    MAX_SUB_TICKETS_PER_TICKET,
    PipelineNodeKind,
    taskGraphOf,
    ticketBranchOf,
    type CreateSubTicketsAnswer,
    type CreatedSubTicket,
    type SubTicketRequest,
    type TicketLibrary,
    type TicketRepository,
} from '@landed/contracts';
import type { JobRepository } from '../../domain/ports/job.repository';
import type { Library } from '../../domain/ports/library';
import type { Memories } from '../../domain/ports/memories';
import type { Pipelines } from '../../domain/ports/pipelines';
import type { Projects, RunProject } from '../../domain/ports/projects';
import type { Repositories } from '../../domain/ports/repositories';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import { JobOver } from '../../domain/run.errors';
import { Ticket, type TicketSnapshot } from '../../domain/ticket/ticket.aggregate';
import { advance, subTicketDepthOf, subTicketSpentOf, type EngineDeps } from '../engine/carry-out';
import { catalogOf, libraryUsedBy, snapshotFor } from '../tickets/create-ticket.use-case';
import { taskTitleOf } from '../tickets/create-task.use-case';
import { jobOfWorker, type CallingWorker } from '../worker-jobs/worker-job-access';

type Deps = EngineDeps & {
    transaction: RunTransaction;
    jobs: JobRepository;
    projects: Projects;
    pipelines: Pipelines;
    library: Library;
    repositories: Repositories;
    memories: Memories;
};

/** A refusal the agent reads: nothing was made. */
class Refused extends Error {}

/** One sub-ticket, worked out before any is made. */
interface Planned {
    readonly request: SubTicketRequest;
    readonly snapshot: TicketSnapshot;
    readonly repos: string[];
    readonly agentName: string | null;
}

/**
 * An agent of a block that "May split into sub-tickets" called `create_sub_tickets`: each
 * item becomes a sub-ticket of the job's ticket in its project — the project's pipeline it
 * names (its default when none) or one agent as a single-agent task — with the parent's
 * repositories or a subset, the memories it names pinned, and a max spend: the one it asks
 * for, else its share of what the parent has left (its sub-tickets' spend counts toward the
 * parent's). Each is pinned to the parent's worker when the parent is pinned (its branch starts
 * from the parent's there), records the parent's run and block that made it, and starts at
 * once. Limits: `MAX_SUB_TICKETS_PER_CALL` per call, `MAX_SUB_TICKETS_PER_TICKET` per ticket,
 * and no splitting at `MAX_SUB_TICKET_DEPTH`. A refusal makes none and says why.
 */
export class CreateSubTickets {
    constructor(private readonly deps: Deps) {}

    async execute(input: {
        worker: CallingWorker;
        jobId: string;
        request: unknown;
    }): Promise<CreateSubTicketsAnswer> {
        const job = await jobOfWorker(this.deps.jobs, input.worker, input.jobId);
        if (job.over) throw new JobOver();
        const parsed = CreateSubTicketsInput.safeParse(input.request);
        if (!parsed.success) {
            return refusal(
                `Give 1 to ${MAX_SUB_TICKETS_PER_CALL} tickets, each with a title (and a description, a pipeline or an agent by name, repositories by key).`,
            );
        }
        try {
            return await this.create(job.workspaceId, job.ticketId, job.runId, parsed.data);
        } catch (error) {
            if (error instanceof Refused) return refusal(error.message);
            throw error;
        }
    }

    private async create(
        workspaceId: string,
        ticketId: string,
        runId: string,
        input: CreateSubTicketsInput,
    ): Promise<CreateSubTicketsAnswer> {
        const parent = await this.deps.transaction.runLocked(`ticket:${ticketId}`, (scope) =>
            scope.tickets.get(workspaceId, ticketId),
        );
        const run = parent?.runOf(runId);
        const node = parent?.runGraph.nodes.find(({ id }) => id === run?.nodeId);
        if (
            parent === null ||
            parent.kind === 'child' ||
            run === undefined ||
            node?.kind !== PipelineNodeKind.enum.agent ||
            !node.maySplit
        ) {
            throw new Refused('This step may not split its ticket into sub-tickets.');
        }
        const userId = parent.createdBy;
        const project = await this.deps.projects.get(userId, workspaceId, parent.projectId);
        const catalog = await catalogOf(this.deps.repositories, workspaceId);
        const contents = await this.deps.library.contentsOf(userId, workspaceId);
        const planned: Planned[] = [];
        for (const request of input.tickets) {
            planned.push(await this.plan(parent, project, catalog, contents, request, userId));
        }

        return this.deps.transaction.runLocked(`project:${parent.projectId}`, async (scope) => {
            const fresh = await scope.tickets.get(workspaceId, parent.id);
            if (fresh === null) throw new Refused('The ticket is gone.');
            if ((await subTicketDepthOf(scope, fresh)) >= MAX_SUB_TICKET_DEPTH) {
                throw new Refused(
                    `A sub-ticket this deep may not split further (at most ${MAX_SUB_TICKET_DEPTH} levels).`,
                );
            }
            const existing = await scope.tickets.listSubTickets(workspaceId, fresh.id);
            if (existing.length + planned.length > MAX_SUB_TICKETS_PER_TICKET) {
                throw new Refused(
                    `A ticket has at most ${MAX_SUB_TICKETS_PER_TICKET} sub-tickets; this one has ${existing.length}, so at most ${MAX_SUB_TICKETS_PER_TICKET - existing.length} more.`,
                );
            }
            // Each one's max spend: as asked, else its share of what the parent has left.
            const left =
                fresh.budgetUsd === null
                    ? null
                    : Math.max(
                          0,
                          fresh.budgetUsd - fresh.spentUsd - (await subTicketSpentOf(scope, fresh)),
                      );
            const share = left === null ? null : Math.floor((left / planned.length) * 100) / 100;
            const made: CreatedSubTicket[] = [];
            for (const { request, snapshot, repos, agentName } of planned) {
                const number = await scope.tickets.nextNumber(fresh.projectId);
                const budgetUsd =
                    request.budgetUsd !== null
                        ? left === null
                            ? request.budgetUsd
                            : Math.min(request.budgetUsd, left)
                        : (share ?? snapshot.budgetUsd);
                const id = this.deps.ids.next();
                if (request.memoryIds.length > 0) {
                    await this.deps.memories.pin(userId, workspaceId, id, request.memoryIds);
                }
                const ticket = Ticket.create({
                    ...snapshot,
                    kind: agentName === null ? 'pipeline' : 'task',
                    parent: null,
                    id,
                    workspaceId,
                    projectId: fresh.projectId,
                    projectKey: fresh.projectKey,
                    number,
                    title: request.title,
                    description: request.description,
                    labels: [],
                    createdBy: fresh.createdBy,
                    createdByName: fresh.createdByName,
                    // Its branch starts from the parent's, on the parent's worker.
                    workerId: fresh.workerId,
                    repos,
                    defaultRepos:
                        request.repositories === null ? snapshot.defaultRepos : [...repos],
                    budgetUsd,
                    pipelineId: agentName === null ? snapshot.pipelineId : null,
                    pipelineName: agentName === null ? snapshot.pipelineName : null,
                    pipelineVersion: agentName === null ? snapshot.pipelineVersion : 0,
                    parentTicketId: fresh.id,
                    parentNumber: fresh.number,
                    // It pins agent versions when its parent does.
                    pinAgents: fresh.pinAgents,
                    origin: {
                        runId: run.id,
                        nodeId: node.id,
                        nodeTitle: node.title,
                        branchFrom: fresh.branch,
                    },
                    createdAt: this.deps.clock.now(),
                });
                await scope.tickets.add(ticket);
                await advance(scope, ticket, { type: 'start' }, this.deps);
                made.push({
                    key: ticket.key,
                    number,
                    title: ticket.title,
                    branch: ticketBranchOf(fresh.projectKey, number),
                    pipelineName: agentName === null ? snapshot.pipelineName : null,
                    agentName,
                    budgetUsd,
                });
            }
            return { tickets: made, error: null };
        });
    }

    /** What one sub-ticket runs with: its pipeline or agent, its repositories. */
    private async plan(
        parent: Ticket,
        project: RunProject,
        catalog: readonly TicketRepository[],
        contents: TicketLibrary,
        request: SubTicketRequest,
        userId: string,
    ): Promise<Planned> {
        const keys = new Set(catalog.map(({ key }) => key));
        const repos =
            request.repositories === null ? [...parent.repos] : [...new Set(request.repositories)];
        const unknown = repos.filter((key) => !keys.has(key));
        if (unknown.length > 0) {
            throw new Refused(
                `"${request.title}" names repositories the workspace does not have: ${unknown.join(', ')} (it has ${[...keys].join(', ') || 'none'}).`,
            );
        }
        const named = (text: string) => text.trim().toLowerCase();
        if (request.agent !== null) {
            const agent = contents.agents.find(
                ({ name }) => named(name) === named(request.agent ?? ''),
            );
            if (agent === undefined) {
                throw new Refused(
                    `There is no agent "${request.agent}"; the workspace has ${contents.agents.map(({ name }) => name).join(', ') || 'none'}.`,
                );
            }
            const task = [request.title, request.description].filter(Boolean).join('\n\n');
            const graph = taskGraphOf({ agentId: agent.id, task, askBeforeFinish: false });
            return {
                request: { ...request, title: taskTitleOf(request.title) },
                snapshot: {
                    repositories: catalog,
                    defaultRepos: project.defaultRepos.filter((key) => keys.has(key)),
                    pipelineId: '',
                    pipelineName: '',
                    pipelineVersion: 0,
                    graph,
                    library: libraryUsedBy(graph, contents),
                    budgetUsd: project.maxSpendPerTicketUsd,
                },
                repos,
                agentName: agent.name,
            };
        }
        const list = await this.deps.pipelines.list(userId, parent.workspaceId, project.id);
        const pipeline =
            request.pipeline === null
                ? (list.pipelines.find(({ isDefault }) => isDefault) ?? list.pipelines[0])
                : list.pipelines.find(({ name }) => named(name) === named(request.pipeline ?? ''));
        if (pipeline === undefined) {
            throw new Refused(
                `The project has no pipeline "${request.pipeline ?? ''}"; it has ${list.pipelines.map(({ name }) => name).join(', ') || 'none'}.`,
            );
        }
        try {
            const snapshot = await snapshotFor(
                this.deps,
                project,
                { userId, workspaceId: parent.workspaceId },
                pipeline.id,
            );
            return { request, snapshot, repos, agentName: null };
        } catch {
            throw new Refused(
                `The pipeline "${pipeline.name}" is not saved without problems, so no ticket can run it.`,
            );
        }
    }
}

const refusal = (error: string): CreateSubTicketsAnswer => ({ tickets: [], error });
