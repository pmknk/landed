import type { TicketDetail, WorkerWait } from '@landed/contracts';
import type { Job } from '../../domain/job/job.aggregate';
import type { ChatRepository } from '../../domain/ports/chat.repository';
import type { InboxRepository } from '../../domain/ports/inbox.repository';
import type { JobRepository } from '../../domain/ports/job.repository';
import type { Projects } from '../../domain/ports/projects';
import type { Repositories } from '../../domain/ports/repositories';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import type { Workers } from '../../domain/ports/workers';
import { suitableWorkers, workerHas } from '../worker-jobs/claim-job.use-case';
import { ticketByNumber } from './ticket-lookup';
import { detailOf, summaryOf } from './ticket-view';

/** One ticket of a project, by its number, with its timeline, for any member. */
export class GetTicket {
    constructor(
        private readonly deps: {
            tickets: TicketRepository;
            jobs: JobRepository;
            inbox: InboxRepository;
            projects: Projects;
            workers: Workers;
            repositories: Repositories;
            chats: ChatRepository;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        projectId: string;
        number: string;
    }): Promise<TicketDetail> {
        await this.deps.projects.get(input.userId, input.workspaceId, input.projectId);
        const ticket = await ticketByNumber(this.deps.tickets, input);
        const [jobs, openItems, subTickets, parent, chat] = await Promise.all([
            this.deps.jobs.listByTicket(ticket.id),
            this.deps.inbox.listOpenByTicket(ticket.id),
            this.deps.tickets.listSubTickets(input.workspaceId, ticket.id),
            ticket.parentTicketId === null
                ? null
                : this.deps.tickets.get(input.workspaceId, ticket.parentTicketId),
            this.deps.chats.chatOfTicket(ticket.id),
        ]);
        const queued = jobs.find(({ state }) => state === 'queued');
        const workerWait =
            queued === undefined ? null : await this.workerWaitOf(input.workspaceId, queued);
        const done = subTickets.filter((sub) => sub.run.status === 'done').length;
        return {
            ...detailOf(ticket, jobs, openItems, workerWait),
            subTicketCount: subTickets.length,
            subTicketsDone: done,
            parentTitle: parent?.title ?? null,
            subTickets: subTickets.map((sub) => ({ ...summaryOf(sub), repos: [...sub.repos] })),
            chat: chat === null ? null : { id: chat.id, title: chat.title },
        };
    }

    /**
     * What a queued job waits for when no online worker can take it: its own worker (offline,
     * or without what it needs), or a worker with its repositories and secrets. Null when one
     * can take it.
     */
    private async workerWaitOf(workspaceId: string, job: Job): Promise<WorkerWait | null> {
        const [workers, repositories] = await Promise.all([
            this.deps.workers.list(workspaceId),
            this.deps.repositories.list(workspaceId),
        ]);
        const needs = job.needs;
        const wait: WorkerWait = {
            workerId: null,
            workerName: null,
            repos: [...needs.repos],
            secrets: [...needs.secrets],
        };
        if (job.workerId !== null) {
            const pinned = workers.find(({ id }) => id === job.workerId);
            if (pinned?.online === true && workerHas(pinned, needs, repositories)) return null;
            return { ...wait, workerId: job.workerId, workerName: pinned?.name ?? null };
        }
        return suitableWorkers(workers, needs, repositories).length > 0 ? null : wait;
    }
}
