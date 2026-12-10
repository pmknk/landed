import type { InboxItemType, InboxList } from '@landed/contracts';
import { InboxItemNotFound } from '../../domain/run.errors';
import type { InboxRepository } from '../../domain/ports/inbox.repository';
import type { People } from '../../domain/ports/people';
import { memberOf } from '../access/run-access';
import { inboxViewOf } from './inbox-view';

/** The workspace's open Inbox items, newest first, and how many of each type, for any member. */
export class ListInbox {
    constructor(private readonly deps: { inbox: InboxRepository; people: People }) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        type: InboxItemType | undefined;
    }): Promise<InboxList> {
        await memberOf(this.deps.people, input, () => new InboxItemNotFound());
        const [items, counts] = await Promise.all([
            this.deps.inbox.listOpen(input.workspaceId, input.type),
            this.deps.inbox.countOpen(input.workspaceId),
        ]);
        return {
            items: items.map(inboxViewOf),
            counts: {
                all: counts.question + counts.stuck,
                question: counts.question,
                stuck: counts.stuck,
            },
        };
    }
}
