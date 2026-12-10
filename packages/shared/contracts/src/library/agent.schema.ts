import { z } from 'zod';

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

/** Everything a person sets on an agent. */
export const AgentSettings = z.object({
    name: AgentName,
    description: z.string().trim().max(MAX_AGENT_DESCRIPTION_LENGTH),
    model: AgentModel,
    instructions: z.string().max(MAX_AGENT_INSTRUCTIONS_LENGTH),
    filesAccess: FilesAccess,
    commands: z.array(CommandPattern).max(MAX_AGENT_LIST_LENGTH),
    internet: InternetAccess,
    /** The sites it may read; used only while `internet` is `sites`. */
    sites: z.array(SiteHost).max(MAX_AGENT_LIST_LENGTH),
    /** Whether it may start helper agents, which get the same rights and limits. */
    subAgents: z.boolean(),
    /** The ids of the blocks it may call as tools. Blocks do not exist yet: always empty. */
    tools: z.array(z.string().trim().min(1).max(100)).max(MAX_AGENT_LIST_LENGTH),
    /** The workspace's skills it can use, by id. */
    skillIds: z.array(z.uuid()).max(MAX_AGENT_LIST_LENGTH),
    /** Whether it also uses the skills in the project repository's `.claude/skills`. */
    useRepositorySkills: z.boolean(),
    /** The most turns one step run may take. */
    maxTurns: z.number().int().min(1).max(MAX_AGENT_TURNS),
    /** The most one step run may spend, in US dollars, to the cent. */
    maxSpendUsd: z.number().min(0.01).max(MAX_AGENT_SPEND_USD).multipleOf(0.01),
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
        internet: InternetAccess.enum.off,
        sites: [],
        subAgents: false,
        tools: [],
        skillIds: [],
        useRepositorySkills: true,
        maxTurns: 40,
        maxSpendUsd: 3,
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
});
export type Agent = z.infer<typeof Agent>;

/** `GET /api/workspaces/:workspaceId/agents`, by name. */
export const AgentList = z.object({ agents: z.array(Agent) });
export type AgentList = z.infer<typeof AgentList>;

/** `POST /api/workspaces/:workspaceId/agents`: the settings and the template it copies, if any. */
export const CreateAgentInput = AgentSettings.extend({ template: AgentTemplate.nullable() });
export type CreateAgentInput = z.infer<typeof CreateAgentInput>;

/**
 * `PUT /api/workspaces/:workspaceId/agents/:agentId`: every setting, and the version the
 * person edited; a save on any other version is refused with `409`.
 */
export const UpdateAgentInput = AgentSettings.extend({ version: z.number().int().positive() });
export type UpdateAgentInput = z.infer<typeof UpdateAgentInput>;
