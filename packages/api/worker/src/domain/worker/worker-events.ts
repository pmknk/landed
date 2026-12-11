import type { DomainEvent } from '@landed/kernel';

/** A worker process said hello: it is online now. */
export class WorkerGreeted implements DomainEvent {
    readonly name = 'WorkerGreeted';

    constructor(
        readonly workspaceId: string,
        readonly workerId: string,
        readonly occurredAt: Date,
    ) {}
}

/** A worker's settings changed: whether its machine's own skills are shown. */
export class WorkerSettingsChanged implements DomainEvent {
    readonly name = 'WorkerSettingsChanged';

    constructor(
        readonly workspaceId: string,
        readonly workerId: string,
        readonly showGlobalSkills: boolean,
        readonly occurredAt: Date,
    ) {}
}
