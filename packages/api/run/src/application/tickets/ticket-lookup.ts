import { ProjectId } from '@landed/contracts';
import { TicketNotFound } from '../../domain/run.errors';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import type { Ticket } from '../../domain/ticket/ticket.aggregate';

/** The project's ticket with this number; throws `TicketNotFound` when it has none. */
export async function ticketByNumber(
    tickets: TicketRepository,
    input: { workspaceId: string; projectId: string; number: string | number },
): Promise<Ticket> {
    const number = Number(input.number);
    // Postgres would fail on a malformed id with its own error (22P02).
    if (!ProjectId.safeParse(input.projectId).success) throw new TicketNotFound();
    if (!Number.isSafeInteger(number) || number < 1) throw new TicketNotFound();
    const ticket = await tickets.getByNumber(input.workspaceId, input.projectId, number);
    if (ticket === null) throw new TicketNotFound();
    return ticket;
}
