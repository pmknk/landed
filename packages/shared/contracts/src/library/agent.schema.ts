import { z } from 'zod';
import { BlockName } from './block-base';
import { InstructionRef, sameInstructionRef } from './instruction.schema';
import { AgentMcpServer, MAX_AGENT_MCP_SERVERS } from './mcp-filter';
import { sameSkillRef, SkillRef } from './skill-location.schema';

// Agent contracts shared by the web app and the API. An agent is a role a pipeline step runs:
// its own instructions, model, access and skills. It runs later on a worker with `claude -p`;
// for now it is configuration only. Schemas set no messages: every refusal is identified by
// its zod issue code, path and params.

export const AgentId = z.uuid();
export type AgentId = z.infer<typeof AgentId>;

/** The longest agent name, counted after trimming. */
export const MAX_AGENT_NAME_LENGTH = 60;
/** The longest agent description, counted after trimming. */
export const MAX_AGENT_DESCRIPTION_LENGTH = 300;
/** The longest instructions, in characters. */
export const MAX_AGENT_INSTRUCTIONS_LENGTH = 20_000;
/** How many commands, sites, tools or skills an agent may list, each. */
export const MAX_AGENT_LIST_LENGTH = 50;

/** The model the agent runs on: bigger models think better and cost more. */
export const AgentModel = z.enum(['opus', 'sonnet', 'haiku']);
export type AgentModel = z.infer<typeof AgentModel>;

/** What the agent may do with the files of the ticket's branch folder. */
export const FilesAccess = z.enum(['read', 'edit']);
export type FilesAccess = z.infer<typeof FilesAccess>;

/** Web search and reading pages: none, any page, or only the listed sites. */
export const InternetAccess = z.enum(['off', 'any', 'sites']);
export type InternetAccess = z.infer<typeof InternetAccess>;

/** The Landed agents a workspace can copy. A copy keeps its template's key. */
export const AgentTemplate = z.enum(['spec-writer', 'coder', 'reviewer', 'test-writer']);
export type AgentTemplate = z.infer<typeof AgentTemplate>;

export const AgentName = z.string().trim().min(1).max(MAX_AGENT_NAME_LENGTH);

/**
 * A shell command pattern the agent may run, e.g. `git diff *`; it becomes `Bash(<pattern>)`.
 * One line, without quotes or parentheses, which would break out of the allowed-tools list.
 */
export const CommandPattern = z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[^"'`()\r\n\\]+$/);
export type CommandPattern = z.infer<typeof CommandPattern>;

/**
 * Which shell commands the agent may run: only its listed patterns (`listed`), or any command
 * (`all`, plain `Bash`), which only an Owner or an Admin may turn on. The listed patterns are
 * kept while it is `all`, unused. `all` means every command, pushing, `gh` and `sudo`
 * included; with `listed`, the guard rails of `GUARD_RAIL_COMMANDS` are refused too.
 */
export const CommandsMode = z.enum(['listed', 'all']);
export type CommandsMode = z.infer<typeof CommandsMode>;

/** A site the agent may read when its internet access is `sites`: a host name, lower case. */
export const SiteHost = z
    .string()
    .trim()
    .toLowerCase()
    .max(253)
    .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/);
export type SiteHost = z.infer<typeof SiteHost>;

/** The highest `maxTurns`. */
export const MAX_AGENT_TURNS = 500;
/** The highest `maxSpendUsd`. */
export const MAX_AGENT_SPEND_USD = 1000;
/** The highest `maxMinutes`: a day. */
export const MAX_AGENT_MINUTES = 1440;
/** A new agent's limits: turns, spend and minutes. */
export const DEFAULT_AGENT_TURNS = 40;
export const DEFAULT_AGENT_SPEND_USD = 3;
export const DEFAULT_AGENT_MINUTES = 120;

/** How many milestones, rules or checks an agent (or an agent block) may have, each. */
export const MAX_AGENT_RULE_LIST_LENGTH = 20;
/** The most times a rule's block runs again after it failed. */
export const MAX_RULE_RETRIES = 5;
/** The most times an agent may fix an answer that failed its checks. */
export const MAX_CHECK_TRIES = 5;
/** How many times an agent may fix an answer that failed its checks, when it is added. */
export const DEFAULT_CHECK_TRIES = 2;

/** A rule's or a check's id, made by the web app. */
export const AgentRuleId = z
    .string()
    .min(1)
    .max(40)
    .regex(/^[A-Za-z0-9_-]+$/);

/** One field a milestone reports (`sha`), and what it holds. */
export const MilestoneField = z.object({
    name: BlockName,
    description: z.string().trim().max(300),
});
export type MilestoneField = z.infer<typeof MilestoneField>;

/**
 * Something the agent reports while it works, without finishing ("Found suspect commit"), with
 * its fields. In a run it is the tool `mcp__landed__milestone_<key>`, whose parameters are the
 * fields; a rule may react to it.
 */
export const Milestone = z.object({
    key: BlockName,
    label: z.string().trim().min(1).max(60),
    /** When the agent should report it. */
    description: z.string().trim().max(300),
    fields: z.array(MilestoneField).max(20),
});
export type Milestone = z.infer<typeof Milestone>;

/** One input of a rule's block: its name and the text passed, which may hold `@milestone.<field>`. */
export const RuleInput = z.object({
    name: BlockName,
    value: z.string().max(2000),
});
export type RuleInput = z.infer<typeof RuleInput>;

/**
 * "When <milestone> → Do <block> → Then give the result to the agent": when the agent reports
 * the milestone, the worker runs the library block with inputs filled from the milestone's
 * fields, and the tool call answers with the block's output and data, in the same session. On
 * Failed it runs the block again up to `retries` times, then gives the failure to the agent.
 */
export const AgentRule = z.object({
    id: AgentRuleId,
    /** The key of the milestone it reacts to. */
    milestone: BlockName,
    blockId: z.uuid(),
    inputs: z.array(RuleInput).max(30),
    retries: z.number().int().min(0).max(MAX_RULE_RETRIES),
});
export type AgentRule = z.infer<typeof AgentRule>;

/** What a check before the hand-off checks. */
export const AgentCheckKind = z.enum(['fields', 'afterMilestone', 'script']);
export type AgentCheckKind = z.infer<typeof AgentCheckKind>;

/**
 * A check on the agent's final answer, run on the worker before it hands off: an output's
 * fields are not empty; an output only after a milestone was reported; or a library script
 * block that reads the answer as JSON in `LANDED_IN_ANSWER` and passes on exit code 0. A check
 * on an output the block does not have never applies.
 */
export const AgentCheck = z.discriminatedUnion('kind', [
    z.object({
        id: AgentRuleId,
        kind: z.literal(AgentCheckKind.enum.fields),
        output: BlockName,
        fields: z.array(BlockName).min(1).max(30),
    }),
    z.object({
        id: AgentRuleId,
        kind: z.literal(AgentCheckKind.enum.afterMilestone),
        output: BlockName,
        milestone: BlockName,
    }),
    z.object({
        id: AgentRuleId,
        kind: z.literal(AgentCheckKind.enum.script),
        blockId: z.uuid(),
    }),
]);
export type AgentCheck = z.infer<typeof AgentCheck>;

/** The script input a custom check reads the answer from: `LANDED_IN_ANSWER`. */
export const CHECK_ANSWER_INPUT = 'answer';

/** What a rule's input refers to a milestone field by: `@milestone.<field>`. */
export const MILESTONE_REF_PREFIX = '@milestone.';

/** The fields `@milestone.<field>` names in a text, each once, in order. */
export function milestoneRefsIn(text: string): string[] {
    const names = [...text.matchAll(/@milestone\.([a-z][a-z0-9_]*)/g)].map(
        (match) => match[1] ?? '',
    );
    return [...new Set(names.filter((name) => name !== ''))];
}

/** Why milestones, rules and checks do not fit together; each with the path it is about. */
export interface RuleIssue {
    readonly path: (string | number)[];
    readonly reason:
        | 'duplicateMilestone'
        | 'duplicateField'
        | 'unknownMilestone'
        | 'unknownMilestoneField'
        | 'duplicateInput';
    readonly ref?: string;
}

/**
 * What is wrong with a set of milestones, rules and checks on their own: keys and fields once,
 * rules and checks naming a milestone of `known` (the milestones they may use, own ones
 * included), and `@milestone.<field>` references to fields of the rule's milestone.
 */
export function ruleIssues(
    own: {
        readonly milestones: readonly Milestone[];
        readonly rules: readonly AgentRule[];
        readonly checks: readonly AgentCheck[];
    },
    known: readonly Milestone[] = own.milestones,
): RuleIssue[] {
    const issues: RuleIssue[] = [];
    const seen = new Set<string>();
    own.milestones.forEach((milestone, index) => {
        if (seen.has(milestone.key)) {
            issues.push({ path: ['milestones', index, 'key'], reason: 'duplicateMilestone' });
        }
        seen.add(milestone.key);
        const fields = new Set<string>();
        milestone.fields.forEach((field, at) => {
            if (fields.has(field.name)) {
                issues.push({
                    path: ['milestones', index, 'fields', at, 'name'],
                    reason: 'duplicateField',
                });
            }
            fields.add(field.name);
        });
    });
    const byKey = new Map(known.map((milestone) => [milestone.key, milestone]));
    own.rules.forEach((rule, index) => {
        const milestone = byKey.get(rule.milestone);
        if (milestone === undefined) {
            issues.push({ path: ['rules', index, 'milestone'], reason: 'unknownMilestone' });
            return;
        }
        const names = new Set<string>();
        rule.inputs.forEach((input, at) => {
            if (names.has(input.name)) {
                issues.push({
                    path: ['rules', index, 'inputs', at, 'name'],
                    reason: 'duplicateInput',
                });
            }
            names.add(input.name);
            for (const field of milestoneRefsIn(input.value)) {
                if (!milestone.fields.some(({ name }) => name === field)) {
                    issues.push({
                        path: ['rules', index, 'inputs', at, 'value'],
                        reason: 'unknownMilestoneField',
                        ref: `${MILESTONE_REF_PREFIX}${field}`,
                    });
                }
            }
        });
    });
    own.checks.forEach((check, index) => {
        if (check.kind === AgentCheckKind.enum.afterMilestone && !byKey.has(check.milestone)) {
            issues.push({ path: ['checks', index, 'milestone'], reason: 'unknownMilestone' });
        }
    });
    return issues;
}

/** Adds the issues of `ruleIssues` to a schema's refinement. */
function refineRules(
    settings: {
        readonly milestones: readonly Milestone[];
        readonly rules: readonly AgentRule[];
        readonly checks: readonly AgentCheck[];
    },
    ctx: z.RefinementCtx,
): void {
    for (const issue of ruleIssues(settings)) {
        ctx.addIssue({
            code: 'custom',
            path: issue.path,
            params: { reason: issue.reason, ...(issue.ref ? { ref: issue.ref } : {}) },
        });
    }
}

/** Everything a person sets on an agent. */
export const AgentSettings = z.object({
    name: AgentName,
    description: z.string().trim().max(MAX_AGENT_DESCRIPTION_LENGTH),
    model: AgentModel,
    instructions: z.string().max(MAX_AGENT_INSTRUCTIONS_LENGTH),
    filesAccess: FilesAccess,
    commands: z.array(CommandPattern).max(MAX_AGENT_LIST_LENGTH),
    /** Only the listed commands, or every command; agents saved before it had `listed`. */
    commandsMode: CommandsMode.default('listed'),
    internet: InternetAccess,
    /** The sites it may read; used only while `internet` is `sites`. */
    sites: z.array(SiteHost).max(MAX_AGENT_LIST_LENGTH),
    /** Whether it may start helper agents, which get the same rights and limits. */
    subAgents: z.boolean(),
    /** The workspace's blocks it may call as tools, by id. */
    tools: z.array(z.uuid()).max(MAX_AGENT_LIST_LENGTH),
    /**
     * Its skills: Landed skills by id, and Repo skills by repository and folder, which a run
     * gets only when its step works in that repository (read from the ticket's branch).
     */
    skills: z
        .array(SkillRef)
        .max(MAX_AGENT_LIST_LENGTH)
        .refine(
            (refs) =>
                refs.every(
                    (ref, index) => refs.findIndex((other) => sameSkillRef(ref, other)) === index,
                ),
            { params: { reason: 'duplicateSkill' } },
        ),
    /**
     * Whether it also uses every skill in its step's repositories' `.claude/skills` (Claude
     * Code loads them from the working folder and each `--add-dir`); off, it gets only the
     * Repo skills it lists.
     */
    useRepositorySkills: z.boolean(),
    /**
     * The instructions it works by, besides its own: Landed ones by id (added to its
     * instructions in every run), Repo ones by repository and file (loaded by Claude Code only
     * when its step works in that repository, from the ticket's branch). Agents saved before
     * instructions had none.
     */
    instructionRefs: z
        .array(InstructionRef)
        .max(MAX_AGENT_LIST_LENGTH)
        .refine(
            (refs) =>
                refs.every(
                    (ref, index) =>
                        refs.findIndex((other) => sameInstructionRef(ref, other)) === index,
                ),
            { params: { reason: 'duplicateInstruction' } },
        )
        .default([]),
    /**
     * The library's MCP servers it may use, each with a tool filter (all, only some, all but
     * some). Agents saved before servers had none.
     */
    mcpServers: z
        .array(AgentMcpServer)
        .max(MAX_AGENT_MCP_SERVERS)
        .refine(
            (servers) =>
                servers.every(
                    (one, index) =>
                        servers.findIndex(({ serverId }) => serverId === one.serverId) === index,
                ),
            { params: { reason: 'duplicateMcpServer' } },
        )
        .default([]),
    /** The most turns one step run may take; null for no limit. */
    maxTurns: z.number().int().min(1).max(MAX_AGENT_TURNS).nullable(),
    /** The most one step run may spend, in US dollars, to the cent; null for no limit. */
    maxSpendUsd: z.number().min(0.01).max(MAX_AGENT_SPEND_USD).multipleOf(0.01).nullable(),
    /**
     * The most minutes one step run may work, not counting the time it waits for a person's
     * answer; the worker stops it then. Null for no limit, which agents saved before it had.
     */
    maxMinutes: z.number().int().min(1).max(MAX_AGENT_MINUTES).nullable().default(null),
    /** What it reports while it works; every pipeline block of it has them. */
    milestones: z.array(Milestone).max(MAX_AGENT_RULE_LIST_LENGTH).default([]),
    /** What happens when it reports a milestone, in every pipeline. */
    rules: z.array(AgentRule).max(MAX_AGENT_RULE_LIST_LENGTH).default([]),
    /** What its answer must pass before it hands off. */
    checks: z.array(AgentCheck).max(MAX_AGENT_RULE_LIST_LENGTH).default([]),
    /** How many times it may fix an answer that failed a check, in the same session. */
    checkTries: z.number().int().min(1).max(MAX_CHECK_TRIES).default(DEFAULT_CHECK_TRIES),
});
export type AgentSettings = z.infer<typeof AgentSettings>;

/** A new agent's settings besides its name: what "Start blank" fills in. */
export function agentDefaults(): Omit<AgentSettings, 'name'> {
    return {
        description: '',
        model: AgentModel.enum.sonnet,
        instructions: '',
        filesAccess: FilesAccess.enum.read,
        commands: [],
        commandsMode: CommandsMode.enum.listed,
        internet: InternetAccess.enum.off,
        sites: [],
        subAgents: false,
        tools: [],
        skills: [],
        useRepositorySkills: true,
        instructionRefs: [],
        mcpServers: [],
        maxTurns: DEFAULT_AGENT_TURNS,
        maxSpendUsd: DEFAULT_AGENT_SPEND_USD,
        maxMinutes: DEFAULT_AGENT_MINUTES,
        milestones: [],
        rules: [],
        checks: [],
        checkTries: DEFAULT_CHECK_TRIES,
    };
}

/** One agent of a workspace. */
export const Agent = AgentSettings.extend({
    id: AgentId,
    /** The Landed agent it was copied from; null for one made from blank. */
    template: AgentTemplate.nullable(),
    /** Starts at 1 and goes up by one on every save. */
    version: z.number().int().positive(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    /** Who turned "All commands" on (their name then), while it is on; null otherwise. */
    commandsAllowedBy: z.string().nullable().default(null),
    /** When "All commands" was turned on, while it is on; null otherwise. */
    commandsAllowedAt: z.iso.datetime().nullable().default(null),
});
export type Agent = z.infer<typeof Agent>;

/**
 * An agent as something stored before agents listed skill references reads it: its
 * `skillIds` become Landed skill references. Tickets started before then keep such copies.
 */
export const StoredAgent = z.preprocess((value) => {
    if (typeof value !== 'object' || value === null || 'skills' in value) return value;
    const { skillIds, ...rest } = value as { skillIds?: unknown };
    const ids = Array.isArray(skillIds) ? skillIds : [];
    return {
        ...rest,
        skills: ids
            .filter((id): id is string => typeof id === 'string')
            .map((skillId) => ({ kind: 'landed', skillId })),
    };
}, Agent);

/** `GET /api/workspaces/:workspaceId/agents`, by name. */
export const AgentList = z.object({ agents: z.array(Agent) });
export type AgentList = z.infer<typeof AgentList>;

/** `POST /api/workspaces/:workspaceId/agents`: the settings and the template it copies, if any. */
export const CreateAgentInput = AgentSettings.extend({
    template: AgentTemplate.nullable(),
}).superRefine(refineRules);
export type CreateAgentInput = z.infer<typeof CreateAgentInput>;

/**
 * `PUT /api/workspaces/:workspaceId/agents/:agentId`: every setting, and the version the
 * person edited; a save on any other version is refused with `409`.
 */
export const UpdateAgentInput = AgentSettings.extend({
    version: z.number().int().positive(),
}).superRefine(refineRules);
export type UpdateAgentInput = z.infer<typeof UpdateAgentInput>;
