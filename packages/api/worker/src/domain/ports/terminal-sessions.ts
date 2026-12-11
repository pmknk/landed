import type { TerminalSessionRecord } from '../terminal/terminal-session';

/** Stores terminal sessions' metadata. */
export interface TerminalSessions {
    add(session: TerminalSessionRecord): Promise<void>;

    /** The session with this id; null when there is none. */
    get(sessionId: string): Promise<TerminalSessionRecord | null>;

    /** The person's sessions on the worker that have not ended, newest first. */
    listOpen(workerId: string, userId: string): Promise<TerminalSessionRecord[]>;

    /** Ends the session at `at`; ending an ended one does nothing. */
    end(sessionId: string, at: Date): Promise<void>;

    /** Ends every open session of the worker except `keep`, at `at`. */
    endAllExcept(workerId: string, keep: readonly string[], at: Date): Promise<void>;
}
