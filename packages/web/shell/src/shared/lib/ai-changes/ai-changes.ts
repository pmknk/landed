import type { PipelineChangeOp } from '@landed/contracts';
import { useSyncExternalStore } from 'react';

// Ask AI hands a pipeline change to the pipeline editor through this small store, keyed by
// the suggestion's id: the chat card puts it here and navigates to the editor, which applies
// it to its map unsaved; the editor says here whether it is open, saved or undone, so the
// card shows that. It lives as long as the page does (nothing is saved by it).

/** A pipeline change Ask AI suggested, as the editor applies it. */
export interface AiPipelineChange {
    readonly suggestionId: string;
    readonly projectId: string;
    readonly pipelineId: string;
    /** What the change does, in a few words. */
    readonly summary: string;
    /** Its operations, with each agent ref that has an id now replaced by the id. */
    readonly ops: readonly PipelineChangeOp[];
    /** The pipeline's version Claude read; the editor says so when the map changed since. */
    readonly baseVersion: number | null;
    /** Bumped each time it is handed over again ("Show on the map"). */
    readonly requestedAt: number;
}

/** Where a handed-over change is: open in the editor (unsaved), saved, or undone. */
export const AiChangeStatus = { Opened: 'opened', Saved: 'saved', Undone: 'undone' } as const;
export type AiChangeStatus = (typeof AiChangeStatus)[keyof typeof AiChangeStatus];

export interface AiChangeState {
    readonly status: AiChangeStatus;
    /** Saved: the pipeline's new version. */
    readonly version: number | null;
}

let byPipeline: ReadonlyMap<string, AiPipelineChange> = new Map();
let states: ReadonlyMap<string, AiChangeState> = new Map();
const listeners = new Set<() => void>();
const emit = () => {
    for (const listener of listeners) listener();
};
const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

/** Hands a change to the editor of its pipeline; the editor applies it when it is shown. */
export function handAiPipelineChange(change: Omit<AiPipelineChange, 'requestedAt'>): void {
    byPipeline = new Map(byPipeline).set(change.pipelineId, {
        ...change,
        requestedAt: Date.now(),
    });
    states = new Map(states).set(change.suggestionId, {
        status: AiChangeStatus.Opened,
        version: null,
    });
    emit();
}

/** Says where a handed-over change is now; an undone or saved one is no longer handed over. */
export function setAiChangeState(
    suggestionId: string,
    status: AiChangeStatus,
    version: number | null = null,
): void {
    states = new Map(states).set(suggestionId, { status, version });
    if (status !== AiChangeStatus.Opened) {
        const next = new Map(byPipeline);
        for (const [pipelineId, change] of next) {
            if (change.suggestionId === suggestionId) next.delete(pipelineId);
        }
        byPipeline = next;
    }
    emit();
}

/** The change handed to this pipeline's editor and not saved or undone yet, if any. */
export function useAiPipelineChange(pipelineId: string): AiPipelineChange | null {
    return useSyncExternalStore(
        subscribe,
        () => byPipeline.get(pipelineId) ?? null,
        () => null,
    );
}

/** Where a suggestion's handed-over change is, while this page lives; null if never handed. */
export function useAiChangeState(suggestionId: string): AiChangeState | null {
    return useSyncExternalStore(
        subscribe,
        () => states.get(suggestionId) ?? null,
        () => null,
    );
}
