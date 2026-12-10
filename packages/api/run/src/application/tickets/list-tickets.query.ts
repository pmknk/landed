import type { TicketList, TicketStatus } from '@landed/contracts';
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
        status: TicketStatus | undefined;
    }): Promise<TicketList> {
        await this.deps.projects.get(input.userId, input.workspaceId, input.projectId);
        const tickets = await this.deps.tickets.listByProject(
            input.workspaceId,
            input.projectId,
            input.status,
        );
        return { tickets: tickets.map(summaryOf) };
    }
}
