import { InboxItemType, type InboxResolution, type TicketDetail } from '@landed/contracts';
import { TicketFinished, TicketNotFound, TicketNotStuck } from '../../domain/run.errors';
import type { People } from '../../domain/ports/people';
import type { Projects } from '../../domain/ports/projects';
import type { RunScope, RunTransaction } from '../../domain/ports/run-transaction';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import type { Ticket } from '../../domain/ticket/ticket.aggregate';
import { memberOf, type Member } from '../access/run-access';
import { advance, type EngineDeps } from '../engine/carry-out';
import { ticketByNumber } from './ticket-lookup';
import { detailOf } from './ticket-view';

/** What a person does to a ticket from its page. */
export const TicketAction = { Stop: 'stop', Retry: 'retry' } as const;
export type TicketAction = (typeof TicketAction)[keyof typeof TicketAction];

/**
 * The ticket's open Inbox items of `type` (any type when null) are resolved by the person's
 * action, so the Inbox records who decided.
 */
export async function resolveOpenItems(
    scope: RunScope,
    ticket: Ticket,
    member: Member,
    resolution: InboxResolution,
    now: Date,
    type: InboxItemType | null,
): Promise<void> {
    for (const item of await scope.inbox.listOpenByTicket(ticket.id)) {
        if (type !== null && item.type !== type) continue;
        item.resolve(member, resolution, now);
        await scope.inbox.save(item);
    }
}

/**
 * Any member stops a ticket, or runs a stuck ticket's block again, from the ticket's page. A
 * ticket that is done or stopped is refused with `TicketFinished`; a retry of a ticket that is
 * not stuck with `TicketNotStuck`. The ticket's open Inbox items are resolved with the action.
 */
export class ActOnTicket {
    constructor(
        private readonly deps: EngineDeps & {
            transaction: RunTransaction;
            tickets: TicketRepository;
            projects: Projects;
            people: People;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        projectId: string;
        number: string;
        action: TicketAction;
    }): Promise<TicketDetail> {
        await this.deps.projects.get(input.userId, input.workspaceId, input.projectId);
        const member = await memberOf(this.deps.people, input, () => new TicketNotFound());
        // Found outside the lock for its id, then read again under it.
        const found = await ticketByNumber(this.deps.tickets, input);
        return this.deps.transaction.runLocked(`ticket:${found.id}`, async (scope) => {
            const ticket = await ticketByNumber(scope.tickets, input);
            if (ticket.finished) throw new TicketFinished();
            const now = this.deps.clock.now();
            if (input.action === TicketAction.Retry) {
                if (ticket.run.status !== 'stuck') throw new TicketNotStuck();
                await resolveOpenItems(
                    scope,
                    ticket,
                    member,
                    { action: 'retry', output: null, data: null, text: null },
                    now,
                    InboxItemType.enum.stuck,
                );
                await advance(scope, ticket, { type: 'retry', by: member.name }, this.deps);
            } else {
                await resolveOpenItems(
                    scope,
                    ticket,
                    member,
                    { action: 'stop', output: null, data: null, text: null },
                    now,
                    null,
                );
                await advance(scope, ticket, { type: 'stop', by: member.name }, this.deps);
            }
            return detailOf(
                ticket,
                await scope.jobs.listByTicket(ticket.id),
                await scope.inbox.listOpenByTicket(ticket.id),
            );
        });
    }
}
