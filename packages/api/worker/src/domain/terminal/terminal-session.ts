import type { TerminalStart } from '@landed/contracts';

/** A terminal session's metadata, as stored. Never its bytes. */
export interface TerminalSessionRecord {
    readonly id: string;
    readonly workspaceId: string;
    readonly workerId: string;
    readonly userId: string;
    readonly start: TerminalStart;
    readonly label: string;
    readonly folder: string;
    readonly branch: string | null;
    readonly ticketKey: string | null;
    readonly startedAt: Date;
    readonly endedAt: Date | null;
}
