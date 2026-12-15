import type { ChatMessage, ConductorSessionView } from '@landed/contracts';
import { createContext, useContext, type ReactNode } from 'react';

/**
 * The step logs a Conductor session shows, filled by the route from the tickets package (the
 * ticket's run log, ADR 0017): a scope that reads the log once, a running step's live tail
 * (expanded: every row of the step), and a step's full log for the inspector's Log tab.
 */
export interface ConductorLogSlots {
    readonly scope: (session: ConductorSessionView, children: ReactNode) => ReactNode;
    readonly tail: (runId: string, expanded: boolean) => ReactNode;
    readonly full: (stepId: string) => ReactNode;
}

export interface ConductorLogs {
    readonly slots: ConductorLogSlots | null;
    /** The Planner turn that wrote a moment (its chat message), when it can be read. */
    readonly plannerTurnAt: (at: string) => ChatMessage | null;
    /** A Planner turn by its chat message's id. */
    readonly plannerTurn: (messageId: string) => ChatMessage | null;
}

export const ConductorLogsContext = createContext<ConductorLogs>({
    slots: null,
    plannerTurnAt: () => null,
    plannerTurn: () => null,
});

export function useConductorLogs(): ConductorLogs {
    return useContext(ConductorLogsContext);
}

/**
 * The Planner turn a moment came from: the turn that was running at `at`, else the last one
 * that started before it.
 */
export function plannerTurnAt(messages: readonly ChatMessage[], at: string): ChatMessage | null {
    const time = Date.parse(at);
    let last: ChatMessage | null = null;
    for (const message of messages) {
        if (message.role !== 'assistant') continue;
        if (Date.parse(message.createdAt) > time + 1_000) break;
        last = message;
    }
    return last;
}
