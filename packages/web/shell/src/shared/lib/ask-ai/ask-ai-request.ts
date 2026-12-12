import { useSyncExternalStore } from 'react';

// A domain page asks "Ask AI" a question through this small store: a button ("Analyze with
// AI" on a ticket's Run tab) puts the request here, and the Ask AI dock (web-assistant) opens,
// starts a new conversation with the item as its context and sends the message at once. The
// shell knows neither domain; the request lives as long as the page does.

/** What a page asks Ask AI: the item it is about (and a step of a ticket), and the message. */
export interface AskAiRequest {
    /** Grows with each request, so the same question asked twice is sent twice. */
    readonly id: number;
    readonly context: {
        readonly kind: string;
        readonly id: string;
        readonly title: string;
        /** A ticket's step: the block run's id and its title. */
        readonly step?: { readonly runId: string; readonly title: string };
    };
    readonly text: string;
}

let pending: AskAiRequest | null = null;
let next = 1;
const listeners = new Set<() => void>();
const emit = () => {
    for (const listener of listeners) listener();
};
const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

/** Asks Ask AI a question about an item; the dock opens and sends it. */
export function requestAskAi(request: Omit<AskAiRequest, 'id'>): void {
    pending = { ...request, id: next };
    next += 1;
    emit();
}

/** The request not taken yet, if any. */
export function useAskAiRequest(): AskAiRequest | null {
    return useSyncExternalStore(
        subscribe,
        () => pending,
        () => null,
    );
}

/** Takes the request (once it is sent, or given up): it is not sent again. */
export function takeAskAiRequest(id: number): void {
    if (pending?.id !== id) return;
    pending = null;
    emit();
}
