import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
    ASK_PERSON_TOOL,
    CREATE_SUB_TICKETS_TOOL,
    CreateSubTicketsInput,
    MAX_SUB_TICKETS_PER_CALL,
    JobMemorySaveInput,
    MAX_QUESTION_SUGGESTIONS,
    QuestionSuggestion,
    READ_MEMORY_TOOL,
    SAVE_MEMORY_TOOL,
    SEARCH_MEMORY_TOOL,
    TOOLS_SERVER,
    UPDATE_TICKET_TOOL,
    UpdateTicketToolInput,
    MAX_AGENT_NOTE_BODY_LENGTH,
    MAX_AGENT_NOTE_SECTIONS,
    MAX_DESCRIPTION_APPEND_LENGTH,
    type JobMilestone,
    type JobTool,
} from '@landed/contracts';
import { z } from 'zod';
import type { BlockResult } from '../block-result';

// The worker's side of an agent's tools. `landed mcp-tools`, which `claude` starts as its MCP
// server, is a thin proxy: it lists and calls tools here, on 127.0.0.1 with a key of this job.
// The worker keeps the token and the secrets; a call runs the block here (or asks a person,
// or notes a milestone and runs its rules)
// and its answer is fetched by long polling, so a wait of hours is fine.

/** What `GET /tools` lists, as MCP tools. */
export interface ToolDescription {
    readonly name: string;
    readonly description: string;
    readonly inputSchema: Record<string, unknown>;
}

/** A tool call's answer for the agent. */
export interface ToolAnswer {
    readonly text: string;
    readonly isError: boolean;
}

/** `GET /calls/:id`: still running, or its answer. */
export const CallPoll = z.union([
    z.object({ done: z.literal(false) }),
    z.object({ done: z.literal(true), text: z.string(), isError: z.boolean() }),
]);
export type CallPoll = z.infer<typeof CallPoll>;

/** How long one `GET /calls/:id` waits for the answer before saying it is still running. */
const POLL_WAIT_MS = 20_000;
/** The largest request body. */
const MAX_BODY = 1024 * 1024;

const PREFIX = `mcp__${TOOLS_SERVER}__`;
/** The name the MCP server gives a tool: its `claude` name without `mcp__landed__`. */
export const serverToolName = (toolName: string): string =>
    toolName.startsWith(PREFIX) ? toolName.slice(PREFIX.length) : toolName;

const AskPersonInput = z.object({
    question: z.string().trim().min(1).max(20_000),
    suggestions: z
        .array(
            z.union([
                z.string().transform((label) => ({ label, description: '' })),
                QuestionSuggestion.extend({ description: z.string().trim().max(1000).default('') }),
            ]),
        )
        .max(MAX_QUESTION_SUGGESTIONS)
        .default([]),
});
export type AskPersonInput = z.infer<typeof AskPersonInput>;

/** An agent job's memory tools: reading and searching, and saving when its block may. */
export interface MemoryHandlers {
    readonly canSave: boolean;
    readonly needsApproval: boolean;
    readonly read: (name: string) => Promise<ToolAnswer>;
    readonly search: (query: string) => Promise<ToolAnswer>;
    readonly save: (input: JobMemorySaveInput) => Promise<ToolAnswer>;
}

/** The memory tools, as MCP lists them. */
export function memoryToolDescriptions(memory: {
    readonly canSave: boolean;
    readonly needsApproval: boolean;
}): ToolDescription[] {
    const text = (description: string) => ({ type: 'string', description });
    const tools: ToolDescription[] = [
        {
            name: serverToolName(READ_MEMORY_TOOL),
            description:
                "Open one of the workspace's memories by its name (from the list in your prompt or search_memory) and read its full text.",
            inputSchema: {
                type: 'object',
                properties: { name: text('The memory name, e.g. payments-staging.') },
                required: ['name'],
                additionalProperties: false,
            },
        },
        {
            name: serverToolName(SEARCH_MEMORY_TOOL),
            description:
                "Search the workspace's memories by words in their name, description or text; answers with names and descriptions.",
            inputSchema: {
                type: 'object',
                properties: { query: text('A few words to look for.') },
                required: ['query'],
                additionalProperties: false,
            },
        },
    ];
    if (memory.canSave) {
        tools.push({
            name: serverToolName(SAVE_MEMORY_TOOL),
            description: `Save something you found out that later runs should know (how a system behaves, a decision and why, a pitfall and its fix) as a memory. Keep it short and factual; never put secrets in it.${memory.needsApproval ? ' It is saved as a draft a person approves.' : ''}`,
            inputSchema: {
                type: 'object',
                properties: {
                    name: text(
                        'A short slug: lower-case words joined by "-", e.g. queue-retry-policy.',
                    ),
                    description: text(
                        'One line, at most 200 characters: what is inside and when it helps. Agents decide by it whether to open the memory.',
                    ),
                    body: text('The memory itself, in Markdown.'),
                    scope: text(
                        'Who should see it: "project" (the default), "workspace", or "repository:<key>" of one of your repositories.',
                    ),
                },
                required: ['name', 'description', 'body'],
                additionalProperties: false,
            },
        });
    }
    return tools;
}

/** `create_sub_tickets`, as MCP lists it, for an agent that may split its ticket. */
export function subTicketsToolDescription(remaining: number): ToolDescription {
    const text = (description: string) => ({ type: 'string', description });
    return {
        name: serverToolName(CREATE_SUB_TICKETS_TOOL),
        description: `Split this ticket into sub-tickets that run in parallel, each on its own branch made from this ticket's branch as it is now (your changes so far are committed first, so they see them). Give each a clear, self-contained title and description. They start at once; a later step of this ticket waits for them and merges their branches. Do not do their work yourself. At most ${MAX_SUB_TICKETS_PER_CALL} per call; this ticket may have ${remaining} more.`,
        inputSchema: {
            type: 'object',
            properties: {
                tickets: {
                    type: 'array',
                    minItems: 1,
                    maxItems: Math.max(1, Math.min(MAX_SUB_TICKETS_PER_CALL, remaining)),
                    items: {
                        type: 'object',
                        properties: {
                            title: text('A short title.'),
                            description: text('What to do, with everything it needs to know.'),
                            pipeline: text(
                                "The project's pipeline it runs, by name; leave out for the default.",
                            ),
                            agent: text(
                                'Instead of a pipeline: one agent of the workspace, by name, that does it as a single task.',
                            ),
                            repositories: {
                                type: 'array',
                                items: { type: 'string' },
                                description:
                                    "Its repositories, by key; leave out for this ticket's.",
                            },
                            memoryIds: {
                                type: 'array',
                                items: { type: 'string' },
                                description: 'Memories to pin on it, by id.',
                            },
                        },
                        required: ['title', 'description'],
                        additionalProperties: false,
                    },
                },
            },
            required: ['tickets'],
            additionalProperties: false,
        },
    };
}

/** `update_ticket`, as MCP lists it, for an agent whose block may update its ticket. */
export function updateTicketToolDescription(): ToolDescription {
    const text = (description: string) => ({ type: 'string', description });
    const labelList = (description: string) => ({
        type: 'array',
        items: { type: 'string' },
        description,
    });
    return {
        name: serverToolName(UPDATE_TICKET_TOOL),
        description: `Write results back to this ticket; every field is optional, give only what changes. \`section\` adds a named section to the ticket's Agent notes, shown on the ticket page apart from the person's description; calling again with the same title replaces that section (at most ${MAX_AGENT_NOTE_SECTIONS} sections, ${MAX_AGENT_NOTE_BODY_LENGTH} characters each). Put results meant for people (a triage, a summary, a report) in a section, not in files. Every change is recorded in the ticket's history with your name and step.`,
        inputSchema: {
            type: 'object',
            properties: {
                section: {
                    type: 'object',
                    description: 'A section of the Agent notes.',
                    properties: {
                        title: text('Its title, e.g. "Triage". The same title replaces it.'),
                        body: text('Its content, in Markdown.'),
                    },
                    required: ['title', 'body'],
                    additionalProperties: false,
                },
                appendToDescription: text(
                    `Markdown added at the end of the description under a divider with your name (at most ${MAX_DESCRIPTION_APPEND_LENGTH} characters). Prefer a section.`,
                ),
                labels: {
                    type: 'object',
                    properties: {
                        add: labelList('Labels to add (short, no commas).'),
                        remove: labelList('Labels to remove.'),
                    },
                    additionalProperties: false,
                },
                type: {
                    type: ['string', 'null'],
                    description: "One of the project's ticket types; null clears it.",
                },
                priority: {
                    type: ['string', 'null'],
                    enum: ['low', 'medium', 'high', 'urgent', null],
                    description: 'How urgent the ticket is; null clears it.',
                },
                title: text(
                    "A new title for the ticket (the old one stays in the ticket's history).",
                ),
            },
            additionalProperties: false,
        },
    };
}

/** Why an `update_ticket` call's arguments are refused, in words the agent reads. */
function updateTicketProblem(error: z.ZodError): string {
    const lines = error.issues.slice(0, 5).map((issue) => {
        const path = issue.path.join('.') || 'input';
        return `- ${path}: ${issue.message}`;
    });
    return `update_ticket was not done; fix these and call again:\n${lines.join('\n')}`;
}

export interface ToolHandlers {
    /** Runs a block tool with the agent's arguments. */
    readonly runBlock: (tool: JobTool, args: Record<string, unknown>) => Promise<BlockResult>;
    /** Asks a person and resolves with the answer. */
    readonly askPerson: (input: AskPersonInput) => Promise<string>;
    /** Notes a milestone the agent reported, runs its rules and answers with their result. */
    readonly milestone: (
        milestone: JobMilestone,
        data: Readonly<Record<string, string>>,
    ) => Promise<ToolAnswer>;
    /** Its memory tools; none when the API could not give its memory. */
    readonly memory?: MemoryHandlers | null;
    /** `create_sub_tickets`, when its block may split the ticket. */
    readonly subTickets?: {
        readonly remaining: number;
        readonly create: (input: CreateSubTicketsInput) => Promise<ToolAnswer>;
    } | null;
    /** `update_ticket`, when its block may update the ticket. */
    readonly updateTicket?: ((input: UpdateTicketToolInput) => Promise<ToolAnswer>) | null;
    /** The Landed test tools its tests permission gives; none without one. */
    readonly tests?: TestToolHandlers | null;
}

/** A job's test tools (`WorkerTestTools`), as the endpoint serves them. */
export interface TestToolHandlers {
    describe(): ToolDescription[];
    handles(name: string): boolean;
    call(name: string, args: Record<string, unknown>): Promise<ToolAnswer>;
}

/** A milestone's tool, as MCP lists it: its fields are its parameters, all required. */
function milestoneDescription({ toolName, milestone }: JobMilestone): ToolDescription {
    return {
        name: serverToolName(toolName),
        description: [
            `Report the milestone "${milestone.label}" when it happens, then go on with your task. It does not finish your work.`,
            milestone.description,
        ]
            .filter(Boolean)
            .join('\n\n'),
        inputSchema: {
            type: 'object',
            properties: Object.fromEntries(
                milestone.fields.map((field) => [
                    field.name,
                    { type: 'string', description: field.description || field.name },
                ]),
            ),
            required: milestone.fields.map(({ name }) => name),
            additionalProperties: false,
        },
    };
}

/**
 * The tools of a job, as MCP lists them: each block tool, each milestone, then `ask_person`.
 */
export function toolDescriptions(
    tools: readonly JobTool[],
    milestones: readonly JobMilestone[] = [],
): ToolDescription[] {
    const blocks = tools.map(({ toolName, block }) => ({
        name: serverToolName(toolName),
        description: [
            block.description || block.name,
            block.outputs.length > 0
                ? `It finishes with one of: ${[...block.outputs.map(({ key, label }) => `"${key}" (${label})`), '"failed" (Failed)'].join(', ')}.`
                : '',
        ]
            .filter(Boolean)
            .join('\n\n'),
        inputSchema: {
            type: 'object',
            properties: Object.fromEntries(
                block.inputs.map((input) => [
                    input.name,
                    { type: 'string', description: input.description || input.name },
                ]),
            ),
            required: block.inputs.filter(({ required }) => required).map(({ name }) => name),
            additionalProperties: false,
        },
    }));
    return [
        ...blocks,
        ...milestones.map(milestoneDescription),
        {
            name: serverToolName(ASK_PERSON_TOOL),
            description:
                "Ask a person of the workspace a question and wait for the answer: use it when you cannot go on without a decision only a person can make. The question goes to the workspace's Inbox; the answer may take hours.",
            inputSchema: {
                type: 'object',
                properties: {
                    question: {
                        type: 'string',
                        description:
                            'The question, with what the person needs to know to answer it.',
                    },
                    suggestions: {
                        type: 'array',
                        description: 'Answers the person can pick, if there are obvious ones.',
                        maxItems: MAX_QUESTION_SUGGESTIONS,
                        items: {
                            type: 'object',
                            properties: {
                                label: { type: 'string' },
                                description: { type: 'string' },
                            },
                            required: ['label'],
                        },
                    },
                },
                required: ['question'],
                additionalProperties: false,
            },
        },
    ];
}

const CallRequest = z.object({
    name: z.string(),
    arguments: z.record(z.string(), z.unknown()).default({}),
});

/**
 * A job's tools on 127.0.0.1, behind a key of the job, for `landed mcp-tools` to list and call:
 * a call starts at once and its answer is fetched by long polling, so a wait of hours is fine.
 * Which tools there are and what a call does is the subclass's.
 */
export abstract class LocalToolServer {
    private server: Server | null = null;
    private readonly key = randomBytes(32).toString('hex');
    private readonly calls = new Map<
        string,
        { answer: ToolAnswer | null; waiters: (() => void)[] }
    >();

    /** The tools, as MCP lists them. */
    protected abstract describe(): ToolDescription[];

    /** Runs one call; every failure is an answer the agent reads. */
    protected abstract run(name: string, args: Record<string, unknown>): Promise<ToolAnswer>;

    /** Starts listening on 127.0.0.1; resolves with its URL and key. */
    async start(): Promise<{ endpoint: string; key: string }> {
        const server = createServer((request, response) => {
            void this.handle(request, response).catch(() => {
                if (!response.headersSent) this.send(response, 500, { error: 'Internal error' });
            });
        });
        server.requestTimeout = 0;
        this.server = server;
        await new Promise<void>((resolve, reject) => {
            server.once('error', reject);
            server.listen(0, '127.0.0.1', () => resolve());
        });
        const { port } = server.address() as AddressInfo;
        return { endpoint: `http://127.0.0.1:${port}`, key: this.key };
    }

    async close(): Promise<void> {
        for (const call of this.calls.values()) for (const wake of call.waiters) wake();
        const server = this.server;
        this.server = null;
        if (server === null) return;
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    private authorized(request: IncomingMessage): boolean {
        const given = Buffer.from(request.headers.authorization ?? '');
        const expected = Buffer.from(`Bearer ${this.key}`);
        return given.length === expected.length && timingSafeEqual(given, expected);
    }

    private send(response: ServerResponse, status: number, body: unknown): void {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(body));
    }

    private async body(request: IncomingMessage): Promise<unknown> {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of request) {
            const buffer = chunk as Buffer;
            size += buffer.length;
            if (size > MAX_BODY) throw new Error('Too large');
            chunks.push(buffer);
        }
        return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as unknown;
    }

    private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
        if (!this.authorized(request)) return this.send(response, 401, { error: 'Unauthorized' });
        const url = new URL(request.url ?? '/', 'http://127.0.0.1');
        if (request.method === 'GET' && url.pathname === '/tools') {
            return this.send(response, 200, { tools: this.describe() });
        }
        if (request.method === 'POST' && url.pathname === '/calls') {
            const call = CallRequest.safeParse(await this.body(request).catch(() => null));
            if (!call.success) return this.send(response, 400, { error: 'Bad call' });
            const id = randomUUID();
            this.calls.set(id, { answer: null, waiters: [] });
            void this.run(call.data.name, call.data.arguments)
                .catch(
                    (error: unknown): ToolAnswer => ({
                        text: error instanceof Error ? error.message : String(error),
                        isError: true,
                    }),
                )
                .then((answer) => {
                    const entry = this.calls.get(id);
                    if (entry === undefined) return;
                    entry.answer = answer;
                    for (const wake of entry.waiters.splice(0)) wake();
                });
            return this.send(response, 201, { id });
        }
        const poll = url.pathname.match(/^\/calls\/([0-9a-f-]{36})$/);
        if (request.method === 'GET' && poll) {
            const id = poll[1] ?? '';
            const entry = this.calls.get(id);
            if (entry === undefined) return this.send(response, 404, { error: 'No such call' });
            if (entry.answer === null) {
                await new Promise<void>((resolve) => {
                    const timer = setTimeout(resolve, POLL_WAIT_MS);
                    entry.waiters.push(() => (clearTimeout(timer), resolve()));
                });
            }
            if (entry.answer === null)
                return this.send(response, 200, { done: false } satisfies CallPoll);
            this.calls.delete(id);
            return this.send(response, 200, { done: true, ...entry.answer } satisfies CallPoll);
        }
        return this.send(response, 404, { error: 'Not found' });
    }
}

/** An agent job's tools: its block tools, its milestones and `ask_person`. */
export class ToolsEndpoint extends LocalToolServer {
    constructor(
        private tools: readonly JobTool[],
        private milestones: readonly JobMilestone[],
        private readonly handlers: ToolHandlers,
    ) {
        super();
    }

    /**
     * Serves other block tools and milestones from now on (the agent was updated while it
     * waited for a person): the next `claude` process lists them.
     */
    replace(tools: readonly JobTool[], milestones: readonly JobMilestone[]): void {
        this.tools = tools;
        this.milestones = milestones;
    }

    protected describe(): ToolDescription[] {
        const memory = this.handlers.memory;
        const split = this.handlers.subTickets;
        return [
            ...toolDescriptions(this.tools, this.milestones),
            ...(memory ? memoryToolDescriptions(memory) : []),
            ...(split ? [subTicketsToolDescription(split.remaining)] : []),
            ...(this.handlers.updateTicket ? [updateTicketToolDescription()] : []),
            ...(this.handlers.tests?.describe() ?? []),
        ];
    }

    /** Runs one call; every failure is an answer the agent reads. */
    protected async run(name: string, args: Record<string, unknown>): Promise<ToolAnswer> {
        try {
            if (name === serverToolName(ASK_PERSON_TOOL)) {
                const input = AskPersonInput.safeParse(args);
                if (!input.success) {
                    return { text: 'ask_person needs a question.', isError: true };
                }
                return { text: await this.handlers.askPerson(input.data), isError: false };
            }
            const split = this.handlers.subTickets;
            if (split && name === serverToolName(CREATE_SUB_TICKETS_TOOL)) {
                const input = CreateSubTicketsInput.safeParse(args);
                if (!input.success) {
                    return {
                        text: `create_sub_tickets needs "tickets": 1 to ${MAX_SUB_TICKETS_PER_CALL} items, each with a title and a description.`,
                        isError: true,
                    };
                }
                return await split.create(input.data);
            }
            const tests = this.handlers.tests;
            if (tests && tests.handles(name)) return await tests.call(name, args);
            const updateTicket = this.handlers.updateTicket;
            if (updateTicket && name === serverToolName(UPDATE_TICKET_TOOL)) {
                const input = UpdateTicketToolInput.safeParse(args);
                if (!input.success)
                    return { text: updateTicketProblem(input.error), isError: true };
                return await updateTicket(input.data);
            }
            const memory = this.handlers.memory;
            if (memory) {
                const text = (key: string) => (typeof args[key] === 'string' ? args[key] : '');
                if (name === serverToolName(READ_MEMORY_TOOL)) {
                    return await memory.read(text('name').trim());
                }
                if (name === serverToolName(SEARCH_MEMORY_TOOL)) {
                    return await memory.search(text('query').trim());
                }
                if (name === serverToolName(SAVE_MEMORY_TOOL) && memory.canSave) {
                    const input = JobMemorySaveInput.safeParse({
                        name: text('name'),
                        description: text('description'),
                        body: text('body'),
                        scope: text('scope').trim() || null,
                    });
                    if (!input.success) {
                        return {
                            text: 'save_memory needs a name (lower-case words joined by "-"), a description of at most 200 characters and a body.',
                            isError: true,
                        };
                    }
                    return await memory.save(input.data);
                }
            }
            const milestone = this.milestones.find(
                ({ toolName }) => serverToolName(toolName) === name,
            );
            if (milestone !== undefined) {
                const data: Record<string, string> = {};
                for (const field of milestone.milestone.fields) {
                    const value = args[field.name];
                    data[field.name] =
                        typeof value === 'string'
                            ? value
                            : value == null
                              ? ''
                              : JSON.stringify(value);
                }
                return await this.handlers.milestone(milestone, data);
            }
            const tool = this.tools.find(({ toolName }) => serverToolName(toolName) === name);
            if (tool === undefined) return { text: `There is no tool ${name}.`, isError: true };
            const result = await this.handlers.runBlock(tool, args);
            const output = tool.block.outputs.find(({ key }) => key === result.output);
            return {
                text: JSON.stringify(
                    { output: result.output, label: output?.label ?? 'Failed', data: result.data },
                    null,
                    2,
                ),
                isError: output === undefined,
            };
        } catch (error) {
            return { text: error instanceof Error ? error.message : String(error), isError: true };
        }
    }
}
