import {
    DEFAULT_CHAT_SPEND_LIMIT_USD,
    GENERAL_CHAT_AGENT,
    type Agent,
    type AgentSettings,
} from '@landed/contracts';

/** The Agent select's value of the built-in General agent. */
export const GENERAL_AGENT = 'general';
/** The Agent select's "New agent…" entry: opens the dialog, selects nothing. */
export const NEW_AGENT = 'new';

/** One agent the chat may run, as the select offers it. */
export interface AgentOption {
    readonly value: string;
    /** The library agent's id; null for General. */
    readonly id: string | null;
    readonly settings: AgentSettings;
}

/** General first, then the library's agents by name. */
export function agentOptionsOf(agents: readonly Agent[]): AgentOption[] {
    return [
        { value: GENERAL_AGENT, id: null, settings: GENERAL_CHAT_AGENT },
        ...agents.map((agent) => ({ value: agent.id, id: agent.id, settings: agent })),
    ];
}

/** Whether the agent may change files (in the chat's scratch copy). */
export const editsCode = (settings: AgentSettings): boolean =>
    settings.filesAccess === 'edit' || settings.commands.length > 0;

/** What a chat with this agent may spend by default: the agent's limit, else $5. */
export const spendLimitOf = (settings: AgentSettings): number =>
    settings.maxSpendUsd ?? DEFAULT_CHAT_SPEND_LIMIT_USD;
