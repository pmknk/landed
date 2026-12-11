import type { Clock } from '@landed/kernel';
import type { InboxItemType, InboxList } from '@landed/contracts';
import { InboxItemNotFound } from '../../domain/run.errors';
import type { InboxRepository } from '../../domain/ports/inbox.repository';
import type { People } from '../../domain/ports/people';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import { summaryOf } from '../tickets/ticket-view';
import { memberOf } from '../access/run-access';
import { inboxViewOf } from './inbox-view';

/** How long a task that is over stays in the Inbox's list, in milliseconds. */
const FINISHED_TASK_SHOWN_MS = 24 * 60 * 60 * 1000;
/** The most tasks the Inbox lists. */
const MAX_TASKS_SHOWN = 50;

/**
 * The workspace's open Inbox items, newest first, and how many of each type, for any member;
 * with its tasks that are not over or finished in the last day.
 */
export class ListInbox {
    constructor(
        private readonly deps: {
            inbox: InboxRepository;
            tickets: TicketRepository;
            people: People;
            clock: Clock;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        type: InboxItemType | undefined;
    }): Promise<InboxList> {
        await memberOf(this.deps.people, input, () => new InboxItemNotFound());
        const since = new Date(this.deps.clock.now().getTime() - FINISHED_TASK_SHOWN_MS);
        const [items, counts, tasks] = await Promise.all([
            this.deps.inbox.listOpen(input.workspaceId, input.type),
            this.deps.inbox.countOpen(input.workspaceId),
            this.deps.tickets.listTasks(input.workspaceId, since, MAX_TASKS_SHOWN),
        ]);
        return {
            items: items.map(inboxViewOf),
            tasks: tasks.map((task) => summaryOf(task)),
            counts: {
                all: counts.question + counts.stuck,
                question: counts.question,
                stuck: counts.stuck,
            },
        };
    }
}
