import type { InboxItem } from '@landed/contracts';
import { InboxItemNotFound } from '../../domain/run.errors';
import type { InboxRepository } from '../../domain/ports/inbox.repository';
import type { People } from '../../domain/ports/people';
import { memberOf } from '../access/run-access';
import { inboxItemOf } from './inbox-lookup';
import { inboxViewOf } from './inbox-view';

/** One Inbox item of the workspace, open or not, for any member. */
export class GetInboxItem {
    constructor(private readonly deps: { inbox: InboxRepository; people: People }) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        itemId: string;
    }): Promise<InboxItem> {
        await memberOf(this.deps.people, input, () => new InboxItemNotFound());
        return inboxViewOf(await inboxItemOf(this.deps.inbox, input));
    }
}
