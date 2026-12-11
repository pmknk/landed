import {
    ChatTicketsQuery,
    JobKind,
    maskCredentials,
    TicketStatus,
    type Block,
    type InboxList,
    type TicketDetail,
    type TicketSummary,
} from '@landed/contracts';
import { z } from 'zod';
import type { ChatRepository } from '../../domain/ports/chat.repository';
import type { JobRepository } from '../../domain/ports/job.repository';
import type { Library } from '../../domain/ports/library';
import type { Pipelines } from '../../domain/ports/pipelines';
import type { Projects, RunProject } from '../../domain/ports/projects';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import { JobNotFound, JobOver, TicketNotFound } from '../../domain/run.errors';
import type { GetInboxItem } from '../inbox/get-inbox-item.query';
import type { ListInbox } from '../inbox/list-inbox.query';
import type { GetTicket } from '../tickets/get-ticket.query';
import type { ListTickets } from '../tickets/list-tickets.query';
import { jobOfWorker, type CallingWorker } from '../worker-jobs/worker-job-access';

/** What a read-only chat tool answers: plain JSON for Claude. */
export type ChatToolAnswer = Readonly<Record<string, unknown>>;

/** How many lines of a block run's log `get_ticket` shows. */
const LOG_TAIL_LINES = 30;
/** How many tickets `list_tickets` shows. */
const MAX_TICKETS = 100;

const Id = z.uuid();

/** The value with every text that looks like a credential masked. */
function masked<T>(value: T): T {
    return JSON.parse(maskCredentials(JSON.stringify(value))) as T;
}

const blockSummary = (block: Block) => ({
    id: block.id,
    kind: block.kind,
    name: block.name,
    description: block.description,
    version: block.version,
});

const ticketSummary = (ticket: TicketSummary) => ({
    id: ticket.id,
    key: ticket.key,
    projectId: ticket.projectId,
    number: ticket.number,
    title: ticket.title,
    kind: ticket.kind,
    status: ticket.status,
    waitingOn: ticket.waitingOn,
    currentBlock: ticket.currentNodeTitle,
    type: ticket.type,
    labels: ticket.labels,
    createdBy: ticket.createdByName,
    updatedAt: ticket.updatedAt,
});

/** A ticket's detail for Claude: its timeline with short log tails, without its map's layout. */
const ticketForChat = (ticket: TicketDetail) => ({
    ...ticketSummary(ticket),
    description: ticket.description,
    branch: ticket.branch,
    repos: ticket.repos,
    costUsd: ticket.costUsd,
    reason: ticket.reason,
    pipelineVersion: ticket.pipelineVersion,
    currentNodeId: ticket.currentNodeId,
    blocks: ticket.nodes,
    timeline: ticket.runs.map((run) => ({ ...run, logTail: run.logTail.slice(-LOG_TAIL_LINES) })),
    loops: ticket.loops,
    repoChanges: ticket.repoChanges,
    pullRequests: ticket.pullRequests,
    openInboxItemIds: ticket.openInboxItemIds,
    earlierRuns: ticket.earlierRuns.map(({ number, status, reason, startedAt, finishedAt }) => ({
        number,
        status,
        reason,
        startedAt,
        finishedAt,
    })),
});

const inboxForChat = (list: InboxList) => ({
    counts: list.counts,
    items: list.items.map((item) => ({
        id: item.id,
        type: item.type,
        state: item.state,
        ticketId: item.ticketId,
        ticketKey: item.ticketKey,
        ticketTitle: item.ticketTitle,
        projectId: item.projectId,
        block: item.nodeTitle,
        agentName: item.agentName,
        question: item.question,
        who: item.who,
        suggestions: item.suggestions,
        outputs: item.outputs.map(({ key, label }) => ({ key, label })),
        reason: item.reason,
        createdAt: item.createdAt,
    })),
    tasks: list.tasks.map(ticketSummary),
});

/**
 * The read-only Landed tools of a chat, for its worker: what the person who sent the message
 * may read of the workspace, through the run context's ports and queries. Only a running
 * `chat` job of the calling worker may ask (`JobNotFound`, `JobOver` otherwise). Nothing here
 * changes anything; ticket and Inbox answers have anything that looks like a credential
 * masked, and no answer carries a secret value or a worker token (Landed keeps neither).
 */
export class ChatReadModel {
    constructor(
        private readonly deps: {
            jobs: JobRepository;
            chats: ChatRepository;
            library: Library;
            projects: Projects;
            pipelines: Pipelines;
            tickets: TicketRepository;
            listTickets: ListTickets;
            getTicket: GetTicket;
            listInbox: ListInbox;
            getInboxItem: GetInboxItem;
        },
    ) {}

    async listAgents(caller: Caller): Promise<ChatToolAnswer> {
        const { userId, workspaceId } = await this.asker(caller);
        const { agents } = await this.deps.library.contentsOf(userId, workspaceId);
        return {
            agents: agents.map((agent) => ({
                id: agent.id,
                name: agent.name,
                description: agent.description,
                model: agent.model,
                skills: agent.skills,
                version: agent.version,
            })),
        };
    }

    async getAgent(caller: Caller, agentId: string): Promise<ChatToolAnswer> {
        const { userId, workspaceId } = await this.asker(caller);
        const { agents, skills } = await this.deps.library.contentsOf(userId, workspaceId);
        const agent = agents.find(({ id }) => id === agentId);
        if (agent === undefined) return { error: `There is no agent ${agentId}.` };
        const landedIds = new Set(
            agent.skills.flatMap((ref) => (ref.kind === 'landed' ? [ref.skillId] : [])),
        );
        return {
            agent,
            skills: skills
                .filter(({ id }) => landedIds.has(id))
                .map(({ id, name, description }) => ({ id, name, description })),
            repoSkills: agent.skills.flatMap((ref) =>
                ref.kind === 'repo' ? [{ folder: ref.folder, repositoryId: ref.repositoryId }] : [],
            ),
        };
    }

    async listSkills(caller: Caller): Promise<ChatToolAnswer> {
        const { userId, workspaceId } = await this.asker(caller);
        const { skills } = await this.deps.library.contentsOf(userId, workspaceId);
        return {
            skills: skills.map((skill) => ({
                id: skill.id,
                name: skill.name,
                description: skill.description,
                folderName: skill.folderName,
                version: skill.version,
            })),
        };
    }

    async getSkill(caller: Caller, skillId: string): Promise<ChatToolAnswer> {
        const { userId, workspaceId } = await this.asker(caller);
        const { skills } = await this.deps.library.contentsOf(userId, workspaceId);
        const skill = skills.find(({ id }) => id === skillId);
        return skill === undefined ? { error: `There is no skill ${skillId}.` } : { skill };
    }

    async listBlocks(caller: Caller, flows: boolean): Promise<ChatToolAnswer> {
        const { userId, workspaceId } = await this.asker(caller);
        const { blocks } = await this.deps.library.contentsOf(userId, workspaceId);
        const shown = blocks.filter(({ kind }) => (kind === 'subpipeline') === flows);
        return flows ? { flows: shown.map(blockSummary) } : { blocks: shown.map(blockSummary) };
    }

    async getBlock(caller: Caller, blockId: string, flow: boolean): Promise<ChatToolAnswer> {
        const { userId, workspaceId } = await this.asker(caller);
        const { blocks } = await this.deps.library.contentsOf(userId, workspaceId);
        const block = blocks.find(
            ({ id, kind }) => id === blockId && (kind === 'subpipeline') === flow,
        );
        if (block === undefined)
            return { error: `There is no ${flow ? 'flow' : 'block'} ${blockId}.` };
        return flow ? { flow: block } : { block };
    }

    async listProjects(caller: Caller): Promise<ChatToolAnswer> {
        const { userId, workspaceId } = await this.asker(caller);
        const projects = await this.deps.projects.list(userId, workspaceId);
        return { projects: projects.map(projectSummary) };
    }

    async getPipeline(caller: Caller, project: string): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        const found = await this.projectBy(asker, project);
        if (found === null) return { error: `There is no project ${project}.` };
        const pipeline = await this.deps.pipelines.get(
            asker.userId,
            asker.workspaceId,
            found.id,
            null,
        );
        return {
            project: projectSummary(found),
            pipeline: pipeline?.name ?? null,
            version: pipeline?.version ?? 0,
            graph: pipeline?.graph ?? null,
        };
    }

    async listTickets(caller: Caller, query: ChatTicketsQuery): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        const filter = ChatTicketsQuery.parse(query);
        const status = TicketStatus.safeParse(filter.status);
        let projects: readonly RunProject[];
        if (filter.project === undefined || filter.project === '') {
            projects = await this.deps.projects.list(asker.userId, asker.workspaceId);
        } else {
            const found = await this.projectBy(asker, filter.project);
            if (found === null) return { error: `There is no project ${filter.project}.` };
            projects = [found];
        }
        const tickets: TicketSummary[] = [];
        for (const project of projects) {
            const list = await this.deps.listTickets.execute({
                ...asker,
                projectId: project.id,
                filter: status.success ? { status: status.data } : {},
            });
            tickets.push(...list.tickets);
        }
        tickets.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        return masked({
            tickets: tickets.slice(0, MAX_TICKETS).map(ticketSummary),
            more: Math.max(0, tickets.length - MAX_TICKETS),
        });
    }

    /** A ticket by its id or its key (`WEB-12`), with its timeline and log tails. */
    async getTicket(caller: Caller, ticket: string): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        let where: { projectId: string; number: string } | null = null;
        if (Id.safeParse(ticket).success) {
            const found = await this.deps.tickets.get(asker.workspaceId, ticket);
            if (found !== null)
                where = { projectId: found.projectId, number: String(found.number) };
        } else {
            const match = /^([A-Za-z][A-Za-z0-9]*)-(\d+)$/.exec(ticket.trim());
            if (match !== null) {
                const projects = await this.deps.projects.list(asker.userId, asker.workspaceId);
                const project = projects.find(
                    ({ key }) => key.toUpperCase() === (match[1] ?? '').toUpperCase(),
                );
                if (project !== undefined)
                    where = { projectId: project.id, number: match[2] ?? '' };
            }
        }
        if (where === null) return { error: `There is no ticket ${ticket}.` };
        try {
            const detail = await this.deps.getTicket.execute({ ...asker, ...where });
            return masked({ ticket: ticketForChat(detail) });
        } catch (error) {
            if (error instanceof TicketNotFound) return { error: `There is no ticket ${ticket}.` };
            throw error;
        }
    }

    async listInbox(caller: Caller): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        const list = await this.deps.listInbox.execute({ ...asker, type: undefined });
        return masked(inboxForChat(list));
    }

    /** One Inbox item, for the context of a message sent from it. */
    async getInboxItem(caller: Caller, itemId: string): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        if (!Id.safeParse(itemId).success) return { error: `There is no Inbox item ${itemId}.` };
        const item = await this.deps.getInboxItem.execute({ ...asker, itemId });
        return masked({ item });
    }

    /** The project with this id or key, as the person sees it; null when there is none. */
    private async projectBy(
        asker: { userId: string; workspaceId: string },
        idOrKey: string,
    ): Promise<RunProject | null> {
        const projects = await this.deps.projects.list(asker.userId, asker.workspaceId);
        const wanted = idOrKey.trim();
        return (
            projects.find(
                ({ id, key }) => id === wanted || key.toUpperCase() === wanted.toUpperCase(),
            ) ?? null
        );
    }

    /**
     * The person a running chat job of the calling worker asks for: its conversation's. Any
     * other job is `JobNotFound`; one that is over, `JobOver`.
     */
    private async asker(caller: Caller): Promise<{ userId: string; workspaceId: string }> {
        const job = await jobOfWorker(this.deps.jobs, caller.worker, caller.jobId);
        const chat = job.payload.chat;
        if (job.payload.kind !== JobKind.enum.chat || chat === null) throw new JobNotFound();
        if (job.over) throw new JobOver();
        const conversation = await this.deps.chats.getConversation(chat.conversationId);
        if (conversation === null || conversation.workspaceId !== job.workspaceId) {
            throw new JobOver();
        }
        return { userId: conversation.userId, workspaceId: conversation.workspaceId };
    }
}

/** Who calls a chat tool: the worker, for one of its jobs. */
export interface Caller {
    readonly worker: CallingWorker;
    readonly jobId: string;
}

const projectSummary = (project: RunProject) => ({
    id: project.id,
    key: project.key,
    name: project.name,
    description: project.description,
    defaultRepositories: project.defaultRepos,
    ticketTypes: project.ticketTypes,
});
