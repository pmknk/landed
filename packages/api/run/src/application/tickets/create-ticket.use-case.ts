import {
    catalogOfLibrary,
    PipelineNodeKind,
    pickPipeline,
    pipelineProblems,
    type CreateTicketInput,
    type PickTicket,
    type PipelineGraph,
    type TicketDetail,
    type TicketLibrary,
    type TicketRepository,
} from '@landed/contracts';
import {
    ChatConversationNotFound,
    PipelineNotReady,
    TicketNotFound,
    UnknownParentTicket,
    UnknownTicketPipeline,
    UnknownTicketRepository,
    UnknownTicketType,
} from '../../domain/run.errors';
import type { Library } from '../../domain/ports/library';
import type { Memories } from '../../domain/ports/memories';
import type { People } from '../../domain/ports/people';
import type { Pipelines } from '../../domain/ports/pipelines';
import type { Projects, RunProject } from '../../domain/ports/projects';
import type { Repositories } from '../../domain/ports/repositories';
import type { RunScope, RunTransaction } from '../../domain/ports/run-transaction';
import { ChatConversation, ChatKind } from '../../domain/chat/chat.aggregate';
import { Ticket, type TicketSnapshot } from '../../domain/ticket/ticket.aggregate';
import { memberOf, type Member } from '../access/run-access';
import { advance, type EngineDeps } from '../engine/carry-out';
import { detailOf } from './ticket-view';

/**
 * The library items a pipeline uses, copied for a ticket: the agents of its agent blocks and
 * their skills and instructions, and the blocks it puts on the map, gives agents as tools or runs in their rules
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
    const skillIds = new Set(
        agents.flatMap(({ skills }) =>
            skills.flatMap((ref) => (ref.kind === 'landed' ? [ref.skillId] : [])),
        ),
    );
    const instructionIds = new Set(
        agents.flatMap(({ instructionRefs }) =>
            instructionRefs.flatMap((ref) => (ref.kind === 'landed' ? [ref.instructionId] : [])),
        ),
    );
    const serverIds = new Set(
        agents.flatMap(({ mcpServers }) => mcpServers.map(({ serverId }) => serverId)),
    );
    return {
        agents,
        mcpServers: library.mcpServers.filter(({ id }) => serverIds.has(id)),
        workerMcpServers: library.workerMcpServers.filter(({ id }) => serverIds.has(id)),
        skills: library.skills.filter(({ id }) => skillIds.has(id)),
        instructions: library.instructions.filter(({ id }) => instructionIds.has(id)),
        blocks: library.blocks.filter(({ id }) => blockIds.has(id)),
        repoKeys: { ...library.repoKeys },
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
    readonly repositories: Repositories;
}

/** The workspace's repositories as a ticket keeps them, by key (folders are not kept). */
export async function catalogOf(
    repositories: Repositories,
    workspaceId: string,
): Promise<TicketRepository[]> {
    return (await repositories.list(workspaceId)).map(({ key, name, mainBranch, remoteUrl }) => ({
        key,
        name,
        mainBranch,
        remoteUrl,
    }));
}

/**
 * A ticket's repositories (`@Ticket.repos`): those chosen, or the project's defaults when none
 * were chosen, without repeats. A key the workspace does not have is `UnknownTicketRepository`.
 */
export function ticketReposOf(
    chosen: readonly string[] | null,
    project: RunProject,
    catalog: readonly TicketRepository[],
): string[] {
    const keys = new Set(catalog.map(({ key }) => key));
    if (chosen === null) return project.defaultRepos.filter((key) => keys.has(key));
    if (chosen.some((key) => !keys.has(key))) throw new UnknownTicketRepository();
    return [...new Set(chosen)];
}

/**
 * What a ticket of the project runs with if it starts now on one of its pipelines (its default
 * when `pipelineId` is null, or when that pipeline was deleted meanwhile): the workspace's
 * repositories, the project's default ones, the pipeline's saved map and the library items it
 * uses. A pipeline whose map is not saved or breaks the rules is refused with
 * `PipelineNotReady`.
 */
export async function snapshotFor(
    deps: StartDeps,
    project: RunProject,
    input: { userId: string; workspaceId: string },
    pipelineId: string | null,
): Promise<TicketSnapshot> {
    const pipeline =
        (await deps.pipelines.get(input.userId, input.workspaceId, project.id, pipelineId)) ??
        (await deps.pipelines.get(input.userId, input.workspaceId, project.id, null));
    if (pipeline === null || pipeline.graph === null) throw new PipelineNotReady();
    const graph = pipeline.graph;
    const contents = await deps.library.contentsOf(input.userId, input.workspaceId);
    if (pipelineProblems(graph, catalogOfLibrary(contents)).length > 0) {
        throw new PipelineNotReady();
    }
    const repositories = await catalogOf(deps.repositories, input.workspaceId);
    return {
        repositories,
        defaultRepos: ticketReposOf(null, project, repositories),
        pipelineId: pipeline.id,
        pipelineName: pipeline.name,
        pipelineVersion: pipeline.version,
        graph,
        library: libraryUsedBy(graph, contents),
        budgetUsd: project.maxSpendPerTicketUsd,
    };
}

/**
 * The pipeline a new ticket gets: the one the person chose (`UnknownTicketPipeline` when the
 * project has no such pipeline), else the first pick rule that matches it, else the project's
 * default.
 */
export async function chosenPipeline(
    deps: StartDeps,
    input: { userId: string; workspaceId: string; projectId: string },
    chosen: string | null,
    ticket: PickTicket,
): Promise<{ id: string; name: string }> {
    const list = await deps.pipelines.list(input.userId, input.workspaceId, input.projectId);
    const id = chosen ?? pickPipeline(list, ticket).pipelineId;
    const found = list.pipelines.find((pipeline) => pipeline.id === id);
    if (found === undefined) throw new UnknownTicketPipeline();
    return { id: found.id, name: found.name };
}

/**
 * Any member creates a ticket in a project, with a title, a description, one of the project's
 * ticket types (`UnknownTicketType` otherwise), labels and repositories (the project's defaults
 * when none are chosen; `UnknownTicketRepository` for a key the workspace does not have). It
 * gets the project's next number and either starts at once — keeping the pipeline and the
 * library items it starts with — or is kept as a draft that a person starts later. Starting
 * needs a saved pipeline without problems (`PipelineNotReady`). The memories it pins are saved
 * before the ticket is (and so before its first job can be claimed), and taken off again when
 * it is not created.
 */
export class CreateTicket {
    constructor(
        private readonly deps: EngineDeps &
            StartDeps & {
                transaction: RunTransaction;
                projects: Projects;
                people: People;
                memories: Memories;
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
        const catalog = await catalogOf(this.deps.repositories, input.workspaceId);
        const repos = ticketReposOf(input.ticket.repos, project, catalog);
        const pipeline = await chosenPipeline(
            this.deps,
            { ...input, projectId: project.id },
            input.ticket.pipelineId,
            { type, labels: input.ticket.labels, repos },
        );
        const snapshot = input.ticket.start
            ? await snapshotFor(this.deps, project, input, pipeline.id)
            : null;
        const ticketId = this.deps.ids.next();
        const memoryIds = input.ticket.memoryIds;
        const chosen = { member, type, repos, pipeline, snapshot };
        if (memoryIds.length === 0) return this.create(input, project, ticketId, catalog, chosen);
        await this.deps.memories.pin(input.userId, input.workspaceId, ticketId, memoryIds);
        try {
            return await this.create(input, project, ticketId, catalog, chosen);
        } catch (error) {
            await this.deps.memories
                .pin(input.userId, input.workspaceId, ticketId, [])
                .catch(() => undefined);
            throw error;
        }
    }

    private create(
        input: { userId: string; workspaceId: string; ticket: CreateTicketInput },
        project: RunProject,
        ticketId: string,
        catalog: readonly TicketRepository[],
        chosen: {
            member: Member;
            type: string | null;
            repos: string[];
            pipeline: { id: string; name: string };
            snapshot: TicketSnapshot | null;
        },
    ): Promise<TicketDetail> {
        const { member, type, repos, pipeline, snapshot } = chosen;
        return this.deps.transaction.runLocked(`project:${project.id}`, async (scope) => {
            const parentNumber = input.ticket.parentNumber;
            const parent =
                parentNumber === null
                    ? null
                    : await scope.tickets.getByNumber(input.workspaceId, project.id, parentNumber);
            if (
                parentNumber !== null &&
                (parent === null || parent.kind !== 'pipeline' || parent.parentTicketId !== null)
            ) {
                throw new UnknownParentTicket();
            }
            const parentFields = {
                parentTicketId: parent?.id ?? null,
                parentNumber: parent?.number ?? null,
                // A sub-ticket pins agent versions when its parent does.
                pinAgents: input.ticket.pinAgents || (parent?.pinAgents ?? false),
            };
            const fields = {
                id: ticketId,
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
                workerId: null,
                repos,
                createdAt: this.deps.clock.now(),
            };
            const ticket =
                snapshot === null
                    ? Ticket.createDraft({
                          ...fields,
                          pipelineId: pipeline.id,
                          pipelineName: pipeline.name,
                          ...parentFields,
                          repositories: [],
                          defaultRepos: ticketReposOf(null, project, catalog),
                      })
                    : Ticket.create({
                          ...fields,
                          ...snapshot,
                          ...parentFields,
                          kind: 'pipeline',
                          parent: null,
                      });
            const chat = await this.chatOf(scope, input);
            await scope.tickets.add(ticket);
            if (chat !== null) {
                // "Turn into ticket": the ticket keeps the chat, the chat shows the ticket.
                await scope.chats.attachToTicket(ticket.id, chat.id);
                chat.linkTicket(
                    {
                        id: ticket.id,
                        projectId: project.id,
                        key: project.key,
                        number: fields.number,
                    },
                    fields.createdAt,
                );
                await scope.chats.saveConversation(chat);
            }
            if (snapshot !== null) await advance(scope, ticket, { type: 'start' }, this.deps);
            return {
                ...detailOf(
                    ticket,
                    await scope.jobs.listByTicket(ticket.id),
                    await scope.inbox.listOpenByTicket(ticket.id),
                ),
                chat: chat === null ? null : { id: chat.id, title: chat.title },
            };
        });
    }

    /** The person's chat the ticket is made from; `ChatConversationNotFound` for another's. */
    private async chatOf(
        scope: RunScope,
        input: { userId: string; workspaceId: string; ticket: CreateTicketInput },
    ): Promise<ChatConversation | null> {
        const chatId = input.ticket.chatId;
        if (chatId === null) return null;
        const chat = await scope.chats.getConversation(chatId);
        if (
            chat === null ||
            chat.kind !== ChatKind.Agent ||
            !chat.isOf(input.userId, input.workspaceId)
        ) {
            throw new ChatConversationNotFound();
        }
        return chat;
    }
}
