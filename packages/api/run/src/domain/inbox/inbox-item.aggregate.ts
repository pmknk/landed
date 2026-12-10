import {
    InboxItemState,
    type InboxItemType,
    type InboxResolution,
    type PipelineNodeKind,
    type QuestionSource,
    type QuestionSuggestion,
    type TicketKind,
    type TicketNodeOutput,
    type TicketReason,
} from '@landed/contracts';
import { InboxItemClosed } from '../run.errors';

/** What an Inbox item shows, fixed when it opens. */
export interface InboxItemContent {
    readonly ticketNumber: number;
    readonly ticketKey: string;
    readonly ticketTitle: string;
    readonly ticketKind: TicketKind;
    readonly nodeId: string;
    readonly nodeTitle: string;
    readonly nodeKind: PipelineNodeKind;
    readonly agentName: string | null;
    readonly source: QuestionSource | null;
    readonly question: string | null;
    readonly who: string | null;
    readonly suggestions: readonly QuestionSuggestion[];
    readonly outputs: readonly TicketNodeOutput[];
    readonly reason: TicketReason | null;
}

/** Everything an Inbox item holds, as it is stored. */
export interface InboxItemProps {
    readonly id: string;
    readonly workspaceId: string;
    readonly projectId: string;
    readonly ticketId: string;
    /** The run of a block it is about; null for a stuck ticket with no run to name. */
    readonly runId: string | null;
    /** An agent's question: the job that asked it. */
    readonly jobId: string | null;
    readonly type: InboxItemType;
    readonly state: InboxItemState;
    readonly content: InboxItemContent;
    readonly createdAt: Date;
    readonly resolvedAt: Date | null;
    readonly resolvedBy: string | null;
    readonly resolvedByName: string | null;
    readonly resolution: InboxResolution | null;
}

/**
 * Something that waits on a person: a question to answer or a stuck ticket to decide on. It
 * opens with what it shows and is resolved once, by whoever answers or decides, or closed when
 * its ticket moves on without it.
 */
export class InboxItem {
    private constructor(private props: InboxItemProps) {}

    static open(
        props: Omit<
            InboxItemProps,
            'state' | 'resolvedAt' | 'resolvedBy' | 'resolvedByName' | 'resolution'
        >,
    ): InboxItem {
        return new InboxItem({
            ...props,
            state: InboxItemState.enum.open,
            resolvedAt: null,
            resolvedBy: null,
            resolvedByName: null,
            resolution: null,
        });
    }

    /** An item as it was stored; for repositories only. */
    static restore(props: InboxItemProps): InboxItem {
        return new InboxItem(props);
    }

    get id(): string {
        return this.props.id;
    }
    get workspaceId(): string {
        return this.props.workspaceId;
    }
    get projectId(): string {
        return this.props.projectId;
    }
    get ticketId(): string {
        return this.props.ticketId;
    }
    get runId(): string | null {
        return this.props.runId;
    }
    get jobId(): string | null {
        return this.props.jobId;
    }
    get type(): InboxItemType {
        return this.props.type;
    }
    get state(): InboxItemState {
        return this.props.state;
    }
    get content(): InboxItemContent {
        return this.props.content;
    }
    get createdAt(): Date {
        return this.props.createdAt;
    }
    get resolvedAt(): Date | null {
        return this.props.resolvedAt;
    }
    get resolvedBy(): string | null {
        return this.props.resolvedBy;
    }
    get resolvedByName(): string | null {
        return this.props.resolvedByName;
    }
    get resolution(): InboxResolution | null {
        return this.props.resolution;
    }

    get isOpen(): boolean {
        return this.props.state === InboxItemState.enum.open;
    }

    /** Throws `InboxItemClosed` unless the item is open. */
    assertOpen(): void {
        if (!this.isOpen) throw new InboxItemClosed();
    }

    /** Someone answered or decided. Throws `InboxItemClosed` unless it is open. */
    resolve(by: { userId: string; name: string }, resolution: InboxResolution, now: Date): void {
        this.assertOpen();
        this.props = {
            ...this.props,
            state: InboxItemState.enum.resolved,
            resolvedAt: now,
            resolvedBy: by.userId,
            resolvedByName: by.name,
            resolution,
        };
    }

    /** Its ticket moved on without it; an item that is not open stays as it is. */
    close(now: Date): void {
        if (!this.isOpen) return;
        this.props = { ...this.props, state: InboxItemState.enum.closed, resolvedAt: now };
    }
}
