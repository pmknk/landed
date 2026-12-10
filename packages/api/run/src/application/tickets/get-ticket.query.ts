import type { TicketDetail } from '@landed/contracts';
import type { InboxRepository } from '../../domain/ports/inbox.repository';
import type { JobRepository } from '../../domain/ports/job.repository';
import type { Projects } from '../../domain/ports/projects';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import { ticketByNumber } from './ticket-lookup';
import { detailOf } from './ticket-view';

/** One ticket of a project, by its number, with its timeline, for any member. */
export class GetTicket {
    constructor(
        private readonly deps: {
            tickets: TicketRepository;
            jobs: JobRepository;
            inbox: InboxRepository;
            projects: Projects;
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
        const [jobs, openItems] = await Promise.all([
            this.deps.jobs.listByTicket(ticket.id),
            this.deps.inbox.listOpenByTicket(ticket.id),
        ]);
        return detailOf(ticket, jobs, openItems);
    }
}
