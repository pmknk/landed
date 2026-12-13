import {
    UpdateAgentInput,
    agentDefaults,
    type Agent,
    type AgentCommandSettings,
    type AgentSettings,
} from '@landed/contracts';
import type { z } from 'zod';

/** The limits of an agent, by their settings' names. */
export type LimitKey = 'maxTurns' | 'maxSpendUsd' | 'maxMinutes';

/**
 * An agent's settings as the editor holds them: the limits as typed, so any text can be typed,
 * and null for "No limit".
 */
export interface AgentDraft extends Omit<AgentSettings, LimitKey> {
    readonly maxTurns: string | null;
    readonly maxSpendUsd: string | null;
    readonly maxMinutes: string | null;
}

/** A limit as the editor shows it typed, from its value. */
export function limitText(key: LimitKey, value: number): string {
    return key === 'maxSpendUsd' ? value.toFixed(2) : String(value);
}

/** The draft an agent's editor starts from. */
export function draftOf(agent: Agent): AgentDraft {
    return {
        name: agent.name,
        description: agent.description,
        model: agent.model,
        instructions: agent.instructions,
        filesAccess: agent.filesAccess,
        commands: [...agent.commands],
        commandsMode: agent.commandsMode,
        internet: agent.internet,
        sites: [...agent.sites],
        subAgents: agent.subAgents,
        tools: [...agent.tools],
        skills: [...agent.skills],
        useRepositorySkills: agent.useRepositorySkills,
        instructionRefs: [...agent.instructionRefs],
        mcpServers: agent.mcpServers.map((one) => ({ ...one, tools: [...one.tools] })),
        maxTurns: agent.maxTurns === null ? null : limitText('maxTurns', agent.maxTurns),
        maxSpendUsd:
            agent.maxSpendUsd === null ? null : limitText('maxSpendUsd', agent.maxSpendUsd),
        maxMinutes: agent.maxMinutes === null ? null : limitText('maxMinutes', agent.maxMinutes),
        milestones: agent.milestones,
        rules: agent.rules,
        checks: agent.checks,
        checkTries: agent.checkTries,
    };
}

/** A typed number, or NaN for anything that is not one (the schema refuses it). */
const numberOf = (typed: string): number => (typed.trim() === '' ? Number.NaN : Number(typed));

/** A typed limit as a number (NaN when it is not one), or null for "No limit". */
const limitOf = (typed: string | null): number | null =>
    typed === null ? null : numberOf(typed.replace(/^\$/, ''));

/** The save the draft makes, checked by the schema the API checks it with. */
export function updateOf(
    draft: AgentDraft,
    version: number,
): z.ZodSafeParseResult<UpdateAgentInput> {
    return UpdateAgentInput.safeParse({
        ...draft,
        maxTurns: limitOf(draft.maxTurns),
        maxSpendUsd: limitOf(draft.maxSpendUsd),
        maxMinutes: limitOf(draft.maxMinutes),
        version,
    });
}

/** The settings the command preview shows: limits that are not numbers yet keep the defaults. */
export function previewOf(draft: AgentDraft): AgentCommandSettings {
    const defaults = agentDefaults();
    const shown = (key: LimitKey): number | null => {
        const value = limitOf(draft[key]);
        return value === null || Number.isFinite(value) ? value : defaults[key];
    };
    return {
        ...draft,
        maxTurns: shown('maxTurns'),
        maxSpendUsd: shown('maxSpendUsd'),
        maxMinutes: shown('maxMinutes'),
    };
}
