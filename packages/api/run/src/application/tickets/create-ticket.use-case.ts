import {
    catalogOfLibrary,
    PipelineNodeKind,
    pipelineProblems,
    type CreateTicketInput,
    type PipelineGraph,
    type TicketDetail,
    type TicketLibrary,
} from '@landed/contracts';
import {
    PipelineNotReady,
    ProjectNeedsWorker,
    TicketNotFound,
    UnknownTicketType,
} from '../../domain/run.errors';
import type { Library } from '../../domain/ports/library';
import type { People } from '../../domain/ports/people';
import type { Pipelines } from '../../domain/ports/pipelines';
import type { Projects, RunProject } from '../../domain/ports/projects';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import { Ticket, type TicketSnapshot } from '../../domain/ticket/ticket.aggregate';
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
    const graphs: PipelineGraph[] = [graph];
    const walked = new Set<string>();
    const walkSubPipelines = () => {
        for (const block of library.blocks) {
            if (block.kind !== 'subpipeline' || !blockIds.has(block.id) || walked.has(block.id)) {
                continue;
            }
            walked.add(block.id);
            graphs.push(block.graph);
        }
    };
    for (let index = 0; index < graphs.length; index += 1) {
        const current = graphs[index];
        if (current !== undefined) collectFrom(current, agentIds, blockIds);
        for (const agent of library.agents.filter(({ id }) => agentIds.has(id))) {
            agent.tools.forEach((id) => blockIds.add(id));
            agent.rules.forEach(({ blockId }) => blockIds.add(blockId));
            agent.checks.forEach((check) => {
                if (check.kind === 'script') blockIds.add(check.blockId);
            });
        }
        walkSubPipelines();
    }
    const agents = library.agents.filter(({ id }) => agentIds.has(id));
    const skillIds = new Set(agents.flatMap(({ skillIds }) => skillIds));
    return {
        agents,
        skills: library.skills.filter(({ id }) => skillIds.has(id)),
        blocks: library.blocks.filter(({ id }) => blockIds.has(id)),
    };
}

/** Notes the agents and blocks the blocks of one map use. */
function collectFrom(graph: PipelineGraph, agentIds: Set<string>, blockIds: Set<string>): void {
    for (const node of graph.nodes) {
        if (node.kind === PipelineNodeKind.enum.agent) {
            if (node.agentId !== null) agentIds.add(node.agentId);
            node.extraTools.forEach((id) => blockIds.add(id));
            node.rules.forEach(({ blockId }) => blockIds.add(blockId));
            node.checks.forEach((check) => {
                if (check.kind === 'script') blockIds.add(check.blockId);
            });
        }
        if (node.kind === PipelineNodeKind.enum.block && node.blockId !== null) {
            blockIds.add(node.blockId);
        }
    }
}

/** The project's ticket type named `type`, as the project spells it; null for none. */
export function ticketTypeOf(project: RunProject, type: string | null): string | null {
    if (type === null) return null;
    const found = project.ticketTypes.find((one) => one.toLowerCase() === type.toLowerCase());
    if (found === undefined) throw new UnknownTicketType();
    return found;
}

/** What starting a ticket needs. */
export interface StartDeps {
    readonly pipelines: Pipelines;
    readonly library: Library;
}

/**
 * What a ticket of the project runs with if it starts now: the project's worker and folder,
 * its saved pipeline and the library items it uses. A project without a worker is refused with
 * `ProjectNeedsWorker`, one whose pipeline is not saved or breaks the rules with
 * `PipelineNotReady`.
 */
export async function snapshotFor(
    deps: StartDeps,
    project: RunProject,
    input: { userId: string; workspaceId: string },
): Promise<TicketSnapshot> {
    if (project.workerId === null) throw new ProjectNeedsWorker();
    const pipeline = await deps.pipelines.get(input.userId, input.workspaceId, project.id);
    if (pipeline.graph === null) throw new PipelineNotReady();
    const graph = pipeline.graph;
    const contents = await deps.library.contentsOf(input.userId, input.workspaceId);
    if (pipelineProblems(graph, catalogOfLibrary(contents)).length > 0) {
        throw new PipelineNotReady();
    }
    return {
        workerId: project.workerId,
        folder: project.folder,
        mainBranch: project.mainBranch,
        pipelineVersion: pipeline.version,
        graph,
        library: libraryUsedBy(graph, contents),
    };
}

/**
 * Any member creates a ticket in a project, with a title, a description, one of the project's
 * ticket types (`UnknownTicketType` otherwise) and labels. It gets the project's next number
 * and either starts at once — keeping the pipeline and the library items it starts with — or
 * is kept as a draft that a person starts later. Starting needs a worker
 * (`ProjectNeedsWorker`) and a saved pipeline without problems (`PipelineNotReady`).
 */
export class CreateTicket {
    constructor(
        private readonly deps: EngineDeps &
            StartDeps & {
                transaction: RunTransaction;
                projects: Projects;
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
        const type = ticketTypeOf(project, input.ticket.type);
        const snapshot = input.ticket.start ? await snapshotFor(this.deps, project, input) : null;

        return this.deps.transaction.runLocked(`project:${project.id}`, async (scope) => {
            const fields = {
                id: this.deps.ids.next(),
                workspaceId: input.workspaceId,
                projectId: project.id,
                projectKey: project.key,
                number: await scope.tickets.nextNumber(project.id),
                title: input.ticket.title,
                description: input.ticket.description,
                type,
                labels: input.ticket.labels,
                createdBy: member.userId,
                createdByName: member.name,
                createdAt: this.deps.clock.now(),
            };
            const ticket =
                snapshot === null
                    ? Ticket.createDraft({
                          ...fields,
                          workerId: project.workerId,
                          folder: project.folder,
                          mainBranch: project.mainBranch,
                      })
                    : Ticket.create({ ...fields, ...snapshot, kind: 'pipeline', parent: null });
            await scope.tickets.add(ticket);
            if (snapshot !== null) await advance(scope, ticket, { type: 'start' }, this.deps);
            return detailOf(
                ticket,
                await scope.jobs.listByTicket(ticket.id),
                await scope.inbox.listOpenByTicket(ticket.id),
            );
        });
    }
}
