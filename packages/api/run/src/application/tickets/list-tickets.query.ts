import type { TicketList, TicketListQuery } from '@landed/contracts';
import type { Projects } from '../../domain/ports/projects';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import { summaryOf } from './ticket-view';

/** A project's tickets, newest first, for any member; one status when it is given. */
export class ListTickets {
    constructor(private readonly deps: { tickets: TicketRepository; projects: Projects }) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        projectId: string;
        filter: TicketListQuery;
    }): Promise<TicketList> {
        await this.deps.projects.get(input.userId, input.workspaceId, input.projectId);
        const [tickets, counts] = await Promise.all([
            this.deps.tickets.listByProject(input.workspaceId, input.projectId, input.filter),
            this.deps.tickets.subTicketCounts(input.workspaceId, input.projectId),
        ]);
        return { tickets: tickets.map((ticket) => summaryOf(ticket, counts.get(ticket.id))) };
    }
}
