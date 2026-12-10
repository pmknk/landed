import type { InboxItem as InboxItemView } from '@landed/contracts';
import type { InboxItem } from '../../domain/inbox/inbox-item.aggregate';

/** The item as the Inbox shows it. */
export function inboxViewOf(item: InboxItem): InboxItemView {
    const content = item.content;
    return {
        id: item.id,
        type: item.type,
        state: item.state,
        projectId: item.projectId,
        ticketId: item.ticketId,
        ticketNumber: content.ticketNumber,
        ticketKey: content.ticketKey,
        ticketTitle: content.ticketTitle,
        ticketKind: content.ticketKind,
        nodeId: content.nodeId,
        nodeTitle: content.nodeTitle,
        nodeKind: content.nodeKind,
        agentName: content.agentName,
        source: content.source,
        question: content.question,
        who: content.who,
        suggestions: [...content.suggestions],
        outputs: content.outputs.map((output) => ({ ...output, fields: [...output.fields] })),
        reason: content.reason,
        createdAt: item.createdAt.toISOString(),
        resolvedAt: item.resolvedAt?.toISOString() ?? null,
        resolvedByName: item.resolvedByName,
        resolution: item.resolution,
    };
}
