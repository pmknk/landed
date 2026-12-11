import type { TerminalSize, TerminalStart, TerminalTarget } from '@landed/contracts';

/** What the worker answered to an open: what runs and where. */
export interface OpenedTerminal {
    readonly label: string;
    readonly folder: string;
    readonly branch: string | null;
}

/** An open the worker refused; its reason is one line in plain words. */
export class TerminalRefused extends Error {
    override readonly name = 'TerminalRefused';
}

/**
 * The relay between browsers and workers' outbound terminal sockets (apps/api). It moves bytes
 * and never keeps or logs them.
 */
export interface TerminalRelay {
    /** Whether the worker's terminal socket is connected now. */
    isConnected(workerId: string): boolean;

    /**
     * Asks the worker to open a pty; resolves with what it opened, rejects with
     * `TerminalRefused` when it refused, or with another error when it did not answer.
     */
    open(
        workerId: string,
        request: {
            sessionId: string;
            target: TerminalTarget;
            start: TerminalStart;
            resumeSessionId: string | null;
            repositoryFolders: readonly string[];
        } & TerminalSize,
    ): Promise<OpenedTerminal>;

    /** Asks the worker to end the session (kill its pty) and closes its viewers. */
    end(workerId: string, sessionId: string): void;
}
