import {
    UpdateAgentInput,
    agentDefaults,
    type Agent,
    type AgentCommandSettings,
    type AgentSettings,
} from '@landed/contracts';
import type { z } from 'zod';

/** An agent's settings as the editor holds them: the limits as typed, so any text can be typed. */
export interface AgentDraft extends Omit<AgentSettings, 'maxTurns' | 'maxSpendUsd'> {
    readonly maxTurns: string;
    readonly maxSpendUsd: string;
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
        internet: agent.internet,
        sites: [...agent.sites],
        subAgents: agent.subAgents,
        tools: [...agent.tools],
        skillIds: [...agent.skillIds],
        useRepositorySkills: agent.useRepositorySkills,
        maxTurns: String(agent.maxTurns),
        maxSpendUsd: agent.maxSpendUsd.toFixed(2),
        milestones: agent.milestones,
        rules: agent.rules,
        checks: agent.checks,
        checkTries: agent.checkTries,
    };
}

/** A typed number, or NaN for anything that is not one (the schema refuses it). */
const numberOf = (typed: string): number => (typed.trim() === '' ? Number.NaN : Number(typed));

/** The save the draft makes, checked by the schema the API checks it with. */
export function updateOf(
    draft: AgentDraft,
    version: number,
): z.ZodSafeParseResult<UpdateAgentInput> {
    return UpdateAgentInput.safeParse({
        ...draft,
        maxTurns: numberOf(draft.maxTurns),
        maxSpendUsd: numberOf(draft.maxSpendUsd.replace(/^\$/, '')),
        version,
    });
}

/** The settings the command preview shows: limits that are not numbers yet keep the defaults. */
export function previewOf(draft: AgentDraft): AgentCommandSettings {
    const defaults = agentDefaults();
    const turns = numberOf(draft.maxTurns);
    const spend = numberOf(draft.maxSpendUsd.replace(/^\$/, ''));
    return {
        ...draft,
        maxTurns: Number.isFinite(turns) ? turns : defaults.maxTurns,
        maxSpendUsd: Number.isFinite(spend) ? spend : defaults.maxSpendUsd,
    };
}
