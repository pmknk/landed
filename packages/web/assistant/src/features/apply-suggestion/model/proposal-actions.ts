import { createContext, useContext } from 'react';

/**
 * What a change set offers its cards: apply some of its proposals through the API (asking for
 * the second confirm first when one warns), or undo applied ones. Absent outside a change set.
 */
export interface ProposalActions {
    readonly messageId: string;
    readonly busy: boolean;
    apply(ids: readonly string[]): Promise<void>;
    undo(ids: readonly string[]): Promise<void>;
}

export const ProposalActionsContext = createContext<ProposalActions | null>(null);

export const useProposalActions = (): ProposalActions | null => useContext(ProposalActionsContext);
