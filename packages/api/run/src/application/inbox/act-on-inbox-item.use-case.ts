import {
    InboxItemType,
    StuckAction,
    TicketReasonCode,
    type ActOnInboxItemInput,
    type InboxItem as InboxItemView,
} from '@landed/contracts';
import {
    InboxItemClosed,
    InboxItemNotFound,
    InvalidAnswer,
    TicketNotFound,
} from '../../domain/run.errors';
import type { InboxRepository } from '../../domain/ports/inbox.repository';
import type { People } from '../../domain/ports/people';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import { memberOf } from '../access/run-access';
import { advance, type EngineDeps } from '../engine/carry-out';
import { inboxItemOf } from './inbox-lookup';
import { inboxViewOf } from './inbox-view';

/**
 * Any member decides on a stuck ticket from the Inbox: run its block again, continue along one
 * of the block's outputs (a wire back is then followed whatever its max), or stop the ticket.
 * A ticket stuck on its max spend may also have it raised (by an amount) and go on, or go on
 * for one more job. An output the block does not have, or a max-spend action on any other
 * stuck ticket, is refused with `InvalidAnswer`; an item that is not open with
 * `InboxItemClosed`. Who decided is kept.
 */
export class ActOnInboxItem {
    constructor(
        private readonly deps: EngineDeps & {
            transaction: RunTransaction;
            inbox: InboxRepository;
            people: People;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        itemId: string;
        act: ActOnInboxItemInput;
    }): Promise<InboxItemView> {
        const member = await memberOf(this.deps.people, input, () => new InboxItemNotFound());
        const found = await inboxItemOf(this.deps.inbox, input);
        if (found.type !== InboxItemType.enum.stuck) throw new InvalidAnswer();
        return this.deps.transaction.runLocked(`ticket:${found.ticketId}`, async (scope) => {
            const item = await inboxItemOf(scope.inbox, input);
            item.assertOpen();
            const ticket = await scope.tickets.get(input.workspaceId, item.ticketId);
            if (ticket === null) throw new TicketNotFound();
            const now = this.deps.clock.now();
            const { act } = input;
            if (act.action === StuckAction.enum.continue) {
                const output = item.content.outputs.find(({ key }) => key === act.output);
                if (output === undefined) throw new InvalidAnswer();
                const data = Object.fromEntries(
                    output.fields.map((field) => [field, (act.data[field] ?? '').trim()]),
                );
                item.resolve(
                    member,
                    { action: act.action, output: output.key, data, text: null },
                    now,
                );
                await scope.inbox.save(item);
                const { ignored } = await advance(
                    scope,
                    ticket,
                    { type: 'continue', output: output.key, data, by: member.name },
                    this.deps,
                );
                if (ignored) throw new InboxItemClosed();
                return inboxViewOf(item);
            }
            if (act.action === StuckAction.enum.skipSubTicket) {
                if (item.content.reason?.code !== TicketReasonCode.enum.mergeConflict) {
                    throw new InvalidAnswer();
                }
                item.resolve(
                    member,
                    { action: act.action, output: null, data: null, text: act.subTicket },
                    now,
                );
                await scope.inbox.save(item);
                const { ignored } = await advance(
                    scope,
                    ticket,
                    { type: 'skipSubTicket', key: act.subTicket, by: member.name },
                    this.deps,
                );
                if (ignored) throw new InvalidAnswer();
                return inboxViewOf(item);
            }
            const onBudget =
                act.action === StuckAction.enum.raiseBudget ||
                act.action === StuckAction.enum.continueOnce;
            if (onBudget && item.content.reason?.code !== TicketReasonCode.enum.ticketBudget) {
                throw new InvalidAnswer();
            }
            if (act.action === StuckAction.enum.raiseBudget) {
                ticket.raiseBudget(act.amountUsd, now);
                await scope.tickets.save(ticket);
            }
            item.resolve(
                member,
                {
                    action: act.action,
                    output: null,
                    data: null,
                    text:
                        act.action === StuckAction.enum.raiseBudget
                            ? `+${act.amountUsd.toFixed(2)} USD`
                            : null,
                },
                now,
            );
            await scope.inbox.save(item);
            const { ignored } = await advance(
                scope,
                ticket,
                act.action === StuckAction.enum.retry
                    ? { type: 'retry', by: member.name }
                    : onBudget
                      ? {
                            type: 'budgetContinue',
                            by: member.name,
                            once: act.action === StuckAction.enum.continueOnce,
                        }
                      : { type: 'stop', by: member.name },
                this.deps,
            );
            if (ignored) throw new InboxItemClosed();
            return inboxViewOf(item);
        });
    }
}
