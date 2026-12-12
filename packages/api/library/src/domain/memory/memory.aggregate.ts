import type { Clock } from '@landed/kernel';
import {
    memoryScopeKey,
    MemoryStatus,
    type MemorySettings,
    type MemorySource,
} from '@landed/contracts';

/** A person who did something to a memory, with their name as it was then. */
export interface MemoryActor {
    readonly id: string;
    readonly name: string | null;
}

export interface MemoryState {
    readonly id: string;
    readonly workspaceId: string;
    readonly settings: MemorySettings;
    readonly status: MemoryStatus;
    readonly source: MemorySource;
    readonly approvedBy: MemoryActor | null;
    readonly approvedAt: Date | null;
    readonly updatedBy: MemoryActor | null;
    readonly version: number;
    readonly createdAt: Date;
    readonly updatedAt: Date;
}

/**
 * What the team or an agent found out and wants later runs to know: a name unique in its
 * scope, a description agents decide by, a Markdown body. A person's memory starts approved
 * (or as a draft); an agent's starts as a draft unless its project saves directly. Every save
 * and every change of status makes a new version.
 */
export class Memory {
    readonly id: string;
    readonly workspaceId: string;
    private state: MemoryState;

    private constructor(state: MemoryState) {
        this.id = state.id;
        this.workspaceId = state.workspaceId;
        this.state = state;
    }

    /** A new memory, at version 1; approved ones are approved by who wrote them. */
    static create(props: {
        id: string;
        workspaceId: string;
        settings: MemorySettings;
        status: MemoryStatus;
        source: MemorySource;
        by: MemoryActor | null;
        clock: Clock;
    }): Memory {
        const now = props.clock.now();
        const approved = props.status === MemoryStatus.enum.approved;
        return new Memory({
            id: props.id,
            workspaceId: props.workspaceId,
            settings: { ...props.settings },
            status: props.status,
            source: { ...props.source },
            approvedBy: approved ? props.by : null,
            approvedAt: approved ? now : null,
            updatedBy: props.by,
            version: 1,
            createdAt: now,
            updatedAt: now,
        });
    }

    /** A memory as it was stored; for repositories only. */
    static restore(state: MemoryState): Memory {
        return new Memory(state);
    }

    get settings(): MemorySettings {
        return { ...this.state.settings };
    }
    get status(): MemoryStatus {
        return this.state.status;
    }
    get source(): MemorySource {
        return { ...this.state.source };
    }
    get approvedBy(): MemoryActor | null {
        return this.state.approvedBy;
    }
    get approvedAt(): Date | null {
        return this.state.approvedAt;
    }
    get updatedBy(): MemoryActor | null {
        return this.state.updatedBy;
    }
    get version(): number {
        return this.state.version;
    }
    get createdAt(): Date {
        return this.state.createdAt;
    }
    get updatedAt(): Date {
        return this.state.updatedAt;
    }
    /** Its scope as one text: `workspace`, `project:<id>`, `repository:<key>`. */
    get scopeKey(): string {
        return memoryScopeKey(this.state.settings.scope);
    }

    /** New settings, as the next version. */
    update(settings: MemorySettings, by: MemoryActor, clock: Clock): void {
        this.state = {
            ...this.state,
            settings: { ...settings },
            updatedBy: by,
            version: this.state.version + 1,
            updatedAt: clock.now(),
        };
    }

    /** Approves it, marks it outdated, or current (approved) again; a draft once more. */
    setStatus(status: MemoryStatus, by: MemoryActor, clock: Clock): void {
        if (status === this.state.status) return;
        const now = clock.now();
        const approving =
            status === MemoryStatus.enum.approved && this.state.status === MemoryStatus.enum.draft;
        this.state = {
            ...this.state,
            status,
            approvedBy: approving ? by : this.state.approvedBy,
            approvedAt: approving ? now : this.state.approvedAt,
            updatedBy: by,
            version: this.state.version + 1,
            updatedAt: now,
        };
    }
}
