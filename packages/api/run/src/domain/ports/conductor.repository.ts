import type { ConductorTypeSettings } from '@landed/contracts';
import type { ConductorSession } from '../conductor/conductor-session';

/** Stores Conductor sessions. */
export interface ConductorRepository {
    add(session: ConductorSession): Promise<void>;
    save(session: ConductorSession): Promise<void>;
    get(sessionId: string): Promise<ConductorSession | null>;
    getByTicket(ticketId: string): Promise<ConductorSession | null>;
    /** The workspace's sessions, the last one changed first. */
    list(workspaceId: string, limit: number): Promise<readonly ConductorSession[]>;
    /** Every session that is not over (the scheduler looks at them). */
    listActive(): Promise<readonly ConductorSession[]>;
    /** A project's ticket types that run "Dynamic (Conductor)"; none while none were saved. */
    typesOf(projectId: string): Promise<readonly ConductorTypeSettings[]>;
    saveTypes(
        workspaceId: string,
        projectId: string,
        types: readonly ConductorTypeSettings[],
        now: Date,
    ): Promise<void>;
}
