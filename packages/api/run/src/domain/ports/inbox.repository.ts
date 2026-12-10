import type { InboxItemType } from '@landed/contracts';
import type { InboxItem } from '../inbox/inbox-item.aggregate';

/** How many of a workspace's items are open, by type. */
export interface OpenInboxCounts {
    readonly question: number;
    readonly stuck: number;
}

/** Stores Inbox items. */
export interface InboxRepository {
    add(item: InboxItem): Promise<void>;

    /** Writes its state and how it was resolved. */
    save(item: InboxItem): Promise<void>;

    /** The workspace's item with this id; null when it has none. */
    get(workspaceId: string, itemId: string): Promise<InboxItem | null>;

    /** The workspace's open items, newest first; only those of `type` when it is given. */
    listOpen(workspaceId: string, type: InboxItemType | undefined): Promise<InboxItem[]>;

    countOpen(workspaceId: string): Promise<OpenInboxCounts>;

    /** The ticket's open items, oldest first. */
    listOpenByTicket(ticketId: string): Promise<InboxItem[]>;
}
