import type { Agent } from '@landed/contracts';
import { createContext, useContext, type ReactNode } from 'react';

/** What the map hands the "New agent" dialog the app draws (web-library's QuickAgentDialog). */
export interface NewAgentSlotProps {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** The agent is in the library: the agent block picks it. */
    readonly onCreated: (agent: Agent) => void;
    /** The worker "Help me write" tries first. */
    readonly preferredWorkerId?: string | null;
}

/** Draws the "New agent" dialog; the app composes it from the library package. */
export type NewAgentSlot = (props: NewAgentSlotProps) => ReactNode;

/** The "New agent" dialog of the map's agent blocks; null where the app gives none. */
export const NewAgentSlotContext = createContext<NewAgentSlot | null>(null);

/** The "New agent" dialog, or null: the agent picker then offers no "New agent…". */
export const useNewAgentSlot = (): NewAgentSlot | null => useContext(NewAgentSlotContext);
