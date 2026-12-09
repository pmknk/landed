import type { DomainEvent } from '@landed/kernel';

/** A user created a workspace and became its Owner. */
export class WorkspaceCreated implements DomainEvent {
    constructor(
        readonly workspaceId: string,
        readonly createdBy: string,
        readonly occurredAt: Date,
    ) {}
}

export type WorkspaceEvent = WorkspaceCreated;
