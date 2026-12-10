import { InboxItemId } from '@landed/contracts';
import type { InboxItem } from '../../domain/inbox/inbox-item.aggregate';
import { InboxItemNotFound } from '../../domain/run.errors';
import type { InboxRepository } from '../../domain/ports/inbox.repository';

/** The workspace's Inbox item with this id; throws `InboxItemNotFound` when it has none. */
export async function inboxItemOf(
    inbox: InboxRepository,
    input: { workspaceId: string; itemId: string },
): Promise<InboxItem> {
    // Postgres would fail on a malformed id with its own error (22P02).
    if (!InboxItemId.safeParse(input.itemId).success) throw new InboxItemNotFound();
    const item = await inbox.get(input.workspaceId, input.itemId);
    if (item === null) throw new InboxItemNotFound();
    return item;
}
