import {
    catalogOfLibrary,
    PipelineNodeKind,
    pipelineProblems,
    type CreateTicketInput,
    type PipelineGraph,
    type TicketDetail,
    type TicketLibrary,
} from '@landed/contracts';
import { PipelineNotReady, ProjectNeedsWorker, TicketNotFound } from '../../domain/run.errors';
import type { Library } from '../../domain/ports/library';
import type { People } from '../../domain/ports/people';
import type { Pipelines } from '../../domain/ports/pipelines';
import type { Projects } from '../../domain/ports/projects';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import { Ticket } from '../../domain/ticket/ticket.aggregate';
import { memberOf } from '../access/run-access';
import { advance, type EngineDeps } from '../engine/carry-out';
import { detailOf } from './ticket-view';

/**
 * The library items a pipeline uses, copied for a ticket: the agents of its agent blocks and
 * their skills, and the blocks it puts on the map, gives agents as tools or runs in their rules
 * and checks.
 */
export function libraryUsedBy(graph: PipelineGraph, library: TicketLibrary): TicketLibrary {
    const agentIds = new Set<string>();
    const blockIds = new Set<string>();
    for (const node of graph.nodes) {
        if (node.kind === PipelineNodeKind.enum.agent) {
            if (node.agentId !== null) agentIds.add(node.agentId);
            node.extraTools.forEach((id) => blockIds.add(id));
            node.rules.forEach(({ blockId }) => blockIds.add(blockId));
            node.checks.forEach((check) => {
                if (check.kind === 'script') blockIds.add(check.blockId);
            });
        }
        if (node.kind === PipelineNodeKind.enum.block) blockIds.add(node.blockId);
    }
    const agents = library.agents.filter(({ id }) => agentIds.has(id));
    const skillIds = new Set(agents.flatMap(({ skillIds }) => skillIds));
    for (const agent of agents) {
        agent.tools.forEach((id) => blockIds.add(id));
        agent.rules.forEach(({ blockId }) => blockIds.add(blockId));
        agent.checks.forEach((check) => {
            if (check.kind === 'script') blockIds.add(check.blockId);
        });
    }
    return {
        agents,
        skills: library.skills.filter(({ id }) => skillIds.has(id)),
        blocks: library.blocks.filter(({ id }) => blockIds.has(id)),
    };
}

/**
 * Any member creates a ticket in a project and starts it at once: it gets the project's next
 * number and keeps the pipeline and the library items it starts with. A project without a
 * worker is refused with `ProjectNeedsWorker`, and one whose pipeline is not saved or breaks
 * the rules with `PipelineNotReady`.
 */
export class CreateTicket {
    constructor(
        private readonly deps: EngineDeps & {
            transaction: RunTransaction;
            projects: Projects;
            pipelines: Pipelines;
            library: Library;
            people: People;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        projectId: string;
        ticket: CreateTicketInput;
    }): Promise<TicketDetail> {
        const project = await this.deps.projects.get(
            input.userId,
            input.workspaceId,
            input.projectId,
        );
        const member = await memberOf(this.deps.people, input, () => new TicketNotFound());
        if (project.workerId === null) throw new ProjectNeedsWorker();
        const pipeline = await this.deps.pipelines.get(
            input.userId,
            input.workspaceId,
            input.projectId,
        );
        if (pipeline.graph === null) throw new PipelineNotReady();
        const graph = pipeline.graph;
        const contents = await this.deps.library.contentsOf(input.userId, input.workspaceId);
        if (pipelineProblems(graph, catalogOfLibrary(contents)).length > 0) {
            throw new PipelineNotReady();
        }
        const library = libraryUsedBy(graph, contents);
        const workerId = project.workerId;

        return this.deps.transaction.runLocked(`project:${project.id}`, async (scope) => {
            const ticket = Ticket.create({
                id: this.deps.ids.next(),
                workspaceId: input.workspaceId,
                projectId: project.id,
                projectKey: project.key,
                number: await scope.tickets.nextNumber(project.id),
                title: input.ticket.title,
                description: input.ticket.description,
                createdBy: member.userId,
                createdByName: member.name,
                workerId,
                folder: project.folder,
                mainBranch: project.mainBranch,
                pipelineVersion: pipeline.version,
                graph,
                library,
                createdAt: this.deps.clock.now(),
            });
            await scope.tickets.add(ticket);
            await advance(scope, ticket, { type: 'start' }, this.deps);
            return detailOf(
                ticket,
                await scope.jobs.listByTicket(ticket.id),
                await scope.inbox.listOpenByTicket(ticket.id),
            );
        });
    }
}
