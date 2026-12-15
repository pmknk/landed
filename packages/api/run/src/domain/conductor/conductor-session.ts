import type { ConductorState } from '@landed/contracts';

/** A Conductor session as it is stored: its row and its state. */
export interface ConductorSessionProps {
    readonly id: string;
    readonly workspaceId: string;
    readonly projectId: string;
    readonly ticketId: string;
    /** The Planner's conversation (kind `conductor`): its turns are its messages. */
    readonly conversationId: string;
    /** The worker the Planner runs on. */
    readonly workerId: string;
    /** Who started it, and their name then. */
    readonly userId: string;
    readonly userName: string;
    readonly title: string;
    readonly state: ConductorState;
    readonly version: number;
    readonly createdAt: Date;
    readonly updatedAt: Date;
}

/**
 * A Conductor session: a Planner driving one ticket. Its state is one value (contracts
 * `ConductorState`), replaced by each change; `version` goes up with each.
 */
export class ConductorSession {
    private constructor(private props: ConductorSessionProps) {}

    static create(props: Omit<ConductorSessionProps, 'version' | 'updatedAt'>): ConductorSession {
        return new ConductorSession({ ...props, version: 0, updatedAt: props.createdAt });
    }

    static restore(props: ConductorSessionProps): ConductorSession {
        return new ConductorSession(props);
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
    get conversationId(): string {
        return this.props.conversationId;
    }
    get workerId(): string {
        return this.props.workerId;
    }
    get userId(): string {
        return this.props.userId;
    }
    get userName(): string {
        return this.props.userName;
    }
    get title(): string {
        return this.props.title;
    }
    get state(): ConductorState {
        return this.props.state;
    }
    get version(): number {
        return this.props.version;
    }
    get createdAt(): Date {
        return this.props.createdAt;
    }
    get updatedAt(): Date {
        return this.props.updatedAt;
    }

    /** Replaces the state (and the title, when given). */
    update(state: ConductorState, now: Date, title?: string): void {
        this.props = {
            ...this.props,
            state,
            title: title ?? this.props.title,
            version: this.props.version + 1,
            updatedAt: now,
        };
    }

    /** Moves the Planner to another worker (its next turn runs there). */
    moveTo(workerId: string, now: Date): void {
        this.props = { ...this.props, workerId, version: this.props.version + 1, updatedAt: now };
    }
}
