import type { TicketStatus } from '@landed/contracts';
import type { Ticket } from '../ticket/ticket.aggregate';

/** Stores tickets. */
export interface TicketRepository {
    /** Stores a new ticket. */
    add(ticket: Ticket): Promise<void>;

    /** Writes the ticket's run, version and times. */
    save(ticket: Ticket): Promise<void>;

    /** The workspace's ticket with this id; null when it has none. */
    get(workspaceId: string, ticketId: string): Promise<Ticket | null>;

    /** The project's ticket with this number; null when it has none. */
    getByNumber(workspaceId: string, projectId: string, number: number): Promise<Ticket | null>;

    /** The project's tickets, newest first; only those with `status` when it is given. */
    listByProject(
        workspaceId: string,
        projectId: string,
        status: TicketStatus | undefined,
    ): Promise<Ticket[]>;

    /** The number the project's next ticket gets: 1 more than its highest, 1 for its first. */
    nextNumber(projectId: string): Promise<number>;
}
