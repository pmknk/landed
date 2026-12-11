import { randomUUID } from 'node:crypto';
import {
    ChatReadTool,
    ChatSuggestionInput,
    MAX_CHAT_SUGGESTIONS,
    SUGGEST_CHANGE_TOOL,
    type ChatSuggestion,
} from '@landed/contracts';
import { z } from 'zod';
import type { WorkerApiClient } from '../../worker/api-client';
import { LocalToolServer, type ToolAnswer, type ToolDescription } from '../agent/tools-endpoint';

// The tools of an "Ask AI" message, served on 127.0.0.1 for `landed mcp-tools --mode chat`:
// the read-only Landed tools, each one `GET` of the job's chat routes with the worker's token
// (which stays here, in the worker), and `suggest_change`, which only records a suggestion for
// the person to apply. Nothing here changes anything in Landed.

const noInput = { type: 'object', properties: {}, additionalProperties: false } as const;

const oneId = (name: string, description: string) => ({
    type: 'object',
    properties: { [name]: { type: 'string', description } },
    required: [name],
    additionalProperties: false,
});

/** What each read-only tool says it does, and its input. */
const READ_TOOLS: Readonly<
    Record<ChatReadTool, { description: string; inputSchema: Record<string, unknown> }>
> = {
    list_agents: {
        description: "List the workspace's agents: id, name, description, model and skill ids.",
        inputSchema: noInput,
    },
    get_agent: {
        description:
            'One agent with everything it is set to: instructions, model, access, tools, skills, limits, milestones, rules and checks, and its version.',
        inputSchema: oneId('agentId', 'The agent id (from list_agents).'),
    },
    list_skills: {
        description: "List the workspace's skills: id, name, when to use it and version.",
        inputSchema: noInput,
    },
    get_skill: {
        description: 'One skill: its SKILL.md body, its other files and its version.',
        inputSchema: oneId('skillId', 'The skill id (from list_skills).'),
    },
    list_blocks: {
        description:
            "List the workspace's library blocks (HTTP, script, MCP): id, kind, name, description.",
        inputSchema: noInput,
    },
    get_block: {
        description:
            'One block with its settings, inputs and outputs. Secrets appear only by name, never by value.',
        inputSchema: oneId('blockId', 'The block id (from list_blocks).'),
    },
    list_flows: {
        description: "List the workspace's flows (reusable parts of a pipeline).",
        inputSchema: noInput,
    },
    get_flow: {
        description: 'One flow with its map (blocks and wires), inputs and outputs.',
        inputSchema: oneId('flowId', 'The flow id (from list_flows).'),
    },
    list_projects: {
        description:
            "List the workspace's projects: id, key (the ticket prefix), name, description, default repositories and ticket types.",
        inputSchema: noInput,
    },
    get_pipeline: {
        description:
            "A project's saved pipeline: its blocks (agents, library blocks, people, waits, flows) and the wires between them, with its version.",
        inputSchema: oneId('project', 'The project id or key (e.g. WEB).'),
    },
    list_tickets: {
        description:
            'List tickets, newest first: of one project, or of all; optionally of one status (draft, running, waiting, stuck, done, stopped).',
        inputSchema: {
            type: 'object',
            properties: {
                project: { type: 'string', description: 'A project id or key; all when left out.' },
                status: { type: 'string', description: 'One status; all when left out.' },
            },
            additionalProperties: false,
        },
    },
    get_ticket: {
        description:
            'One ticket with its description, its timeline (each block run: output, error, cost, status and the tail of its log) and its pull requests.',
        inputSchema: oneId('ticket', 'The ticket key (e.g. WEB-12) or id.'),
    },
    list_inbox: {
        description:
            "The workspace's open Inbox items (questions for people, stuck tickets) and its recent tasks.",
        inputSchema: noInput,
    },
};

const SUGGEST_DESCRIPTION = [
    'Suggest ONE change for the person to review. It changes nothing: the person sees it as a card with a diff and decides whether to apply it.',
    'Kinds and their fields:',
    '- agentInstructions: agentId, newText (the full new instructions)',
    '- skillBody: skillId, newText (the full new SKILL.md body, without front matter)',
    '- addSkillToAgent: agentId, skillId',
    '- ticketDescription: ticketId (the id, not the key), newText (the full new description; only drafts can be edited)',
    '- pipelineNote: projectId, text (a note added to the project description)',
    'Always add `reason`: one sentence on why. Read the item first so newText keeps what should stay.',
].join('\n');

const SUGGEST_SCHEMA = {
    type: 'object',
    properties: {
        kind: {
            type: 'string',
            enum: [
                'agentInstructions',
                'skillBody',
                'addSkillToAgent',
                'ticketDescription',
                'pipelineNote',
            ],
        },
        agentId: { type: 'string' },
        skillId: { type: 'string' },
        ticketId: { type: 'string' },
        projectId: { type: 'string' },
        newText: { type: 'string' },
        text: { type: 'string' },
        reason: { type: 'string', description: 'One sentence: why this change helps.' },
    },
    required: ['kind', 'reason'],
    additionalProperties: false,
} as const;

const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const enc = encodeURIComponent;

/** The API path of a read-only tool's call; an error message for a call that is not one. */
function readPath(name: ChatReadTool, args: Record<string, unknown>): string | { error: string } {
    const need = (key: string): string | { error: string } => {
        const value = str(args[key]).trim();
        return value === '' ? { error: `${name} needs ${key}.` } : enc(value);
    };
    const withId = (base: string, key: string): string | { error: string } => {
        const id = need(key);
        return typeof id === 'string' ? `${base}/${id}` : id;
    };
    switch (name) {
        case 'list_agents':
            return 'agents';
        case 'get_agent':
            return withId('agents', 'agentId');
        case 'list_skills':
            return 'skills';
        case 'get_skill':
            return withId('skills', 'skillId');
        case 'list_blocks':
            return 'blocks';
        case 'get_block':
            return withId('blocks', 'blockId');
        case 'list_flows':
            return 'flows';
        case 'get_flow':
            return withId('flows', 'flowId');
        case 'list_projects':
            return 'projects';
        case 'get_pipeline': {
            const project = need('project');
            return typeof project === 'string' ? `projects/${project}/pipeline` : project;
        }
        case 'list_tickets': {
            const query = new URLSearchParams();
            if (str(args['project']).trim() !== '') query.set('project', str(args['project']));
            if (str(args['status']).trim() !== '') query.set('status', str(args['status']));
            const text = query.toString();
            return text === '' ? 'tickets' : `tickets?${text}`;
        }
        case 'get_ticket':
            return withId('tickets', 'ticket');
        case 'list_inbox':
            return 'inbox';
    }
}

const Named = z.looseObject({ name: z.string() });
const AgentAnswer = z.looseObject({ agent: Named });
const SkillAnswer = z.looseObject({ skill: Named });
const TicketAnswer = z.looseObject({
    ticket: z.looseObject({
        id: z.string(),
        key: z.string(),
        title: z.string(),
        projectId: z.string(),
        number: z.number().int().positive(),
        status: z.string(),
    }),
});
const ProjectsAnswer = z.looseObject({
    projects: z.array(z.looseObject({ id: z.string(), name: z.string() })),
});

export interface ChatToolsOptions {
    readonly api: WorkerApiClient;
    readonly jobId: string;
    readonly signal: AbortSignal;
    /** Told of every call, for the log and the status line. */
    readonly onCall: (name: string, args: Record<string, unknown>) => void;
    /** Told when a suggestion is recorded. */
    readonly onSuggestion: (suggestions: readonly ChatSuggestion[]) => void;
}

/** The tools of one chat message, and the suggestions it recorded. */
export class ChatToolServer extends LocalToolServer {
    private readonly recorded: ChatSuggestion[] = [];

    constructor(private readonly options: ChatToolsOptions) {
        super();
    }

    get suggestions(): readonly ChatSuggestion[] {
        return this.recorded;
    }

    protected describe(): ToolDescription[] {
        return [
            ...ChatReadTool.options.map((name) => ({ name, ...READ_TOOLS[name] })),
            {
                name: SUGGEST_CHANGE_TOOL,
                description: SUGGEST_DESCRIPTION,
                inputSchema: { ...SUGGEST_SCHEMA },
            },
        ];
    }

    protected async run(name: string, args: Record<string, unknown>): Promise<ToolAnswer> {
        this.options.onCall(name, args);
        if (name === SUGGEST_CHANGE_TOOL) return this.suggest(args);
        const tool = ChatReadTool.safeParse(name);
        if (!tool.success) return { text: `There is no tool ${name}.`, isError: true };
        const path = readPath(tool.data, args);
        if (typeof path !== 'string') return { text: path.error, isError: true };
        const answer = await this.read(path);
        const failed =
            typeof answer === 'object' && answer !== null && 'error' in answer
                ? String((answer as { error: unknown }).error)
                : null;
        return failed === null
            ? { text: JSON.stringify(answer, null, 1), isError: false }
            : { text: failed, isError: true };
    }

    private read(path: string): Promise<unknown> {
        return this.options.api.chatRead(this.options.jobId, path, this.options.signal);
    }

    /** Checks a suggestion against the workspace, names its item, and records it. */
    private async suggest(args: Record<string, unknown>): Promise<ToolAnswer> {
        if (this.recorded.length >= MAX_CHAT_SUGGESTIONS) {
            return {
                text: `At most ${MAX_CHAT_SUGGESTIONS} suggestions per answer.`,
                isError: true,
            };
        }
        const parsed = ChatSuggestionInput.safeParse(args);
        if (!parsed.success) {
            return {
                text: `The suggestion does not fit its kind: ${parsed.error.issues
                    .map((issue) => `${issue.path.join('.') || 'kind'}: ${issue.message}`)
                    .join('; ')}`,
                isError: true,
            };
        }
        const input = parsed.data;
        const base = { id: randomUUID(), applied: false, projectId: null, number: null };
        let suggestion: ChatSuggestion;
        switch (input.kind) {
            case 'agentInstructions': {
                const agent = AgentAnswer.safeParse(
                    await this.read(`agents/${enc(input.agentId)}`),
                );
                if (!agent.success) return { text: 'There is no such agent.', isError: true };
                suggestion = { ...input, ...base, title: agent.data.agent.name, skillName: null };
                break;
            }
            case 'skillBody': {
                const skill = SkillAnswer.safeParse(
                    await this.read(`skills/${enc(input.skillId)}`),
                );
                if (!skill.success) return { text: 'There is no such skill.', isError: true };
                suggestion = { ...input, ...base, title: skill.data.skill.name, skillName: null };
                break;
            }
            case 'addSkillToAgent': {
                const [agent, skill] = await Promise.all([
                    this.read(`agents/${enc(input.agentId)}`).then((a) => AgentAnswer.safeParse(a)),
                    this.read(`skills/${enc(input.skillId)}`).then((a) => SkillAnswer.safeParse(a)),
                ]);
                if (!agent.success) return { text: 'There is no such agent.', isError: true };
                if (!skill.success) return { text: 'There is no such skill.', isError: true };
                suggestion = {
                    ...input,
                    ...base,
                    title: agent.data.agent.name,
                    skillName: skill.data.skill.name,
                };
                break;
            }
            case 'ticketDescription': {
                const ticket = TicketAnswer.safeParse(
                    await this.read(`tickets/${enc(input.ticketId)}`),
                );
                if (!ticket.success) return { text: 'There is no such ticket.', isError: true };
                const found = ticket.data.ticket;
                suggestion = {
                    ...input,
                    ...base,
                    ticketId: found.id,
                    title: `${found.key} · ${found.title}`,
                    projectId: found.projectId,
                    number: found.number,
                    skillName: null,
                };
                break;
            }
            case 'pipelineNote': {
                const projects = ProjectsAnswer.safeParse(await this.read('projects'));
                const project = projects.success
                    ? projects.data.projects.find(({ id }) => id === input.projectId)
                    : undefined;
                if (project === undefined) {
                    return { text: 'There is no such project.', isError: true };
                }
                suggestion = {
                    ...input,
                    ...base,
                    projectId: input.projectId,
                    title: project.name,
                    skillName: null,
                };
                break;
            }
        }
        this.recorded.push(suggestion);
        this.options.onSuggestion(this.recorded);
        return {
            text: 'Recorded. The person sees it as a card with a diff and an Apply button; nothing was changed. Mention it briefly in your answer.',
            isError: false,
        };
    }
}
