import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
    ASK_PERSON_TOOL,
    MAX_QUESTION_SUGGESTIONS,
    QuestionSuggestion,
    TOOLS_SERVER,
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
        private readonly tools: readonly JobTool[],
        private readonly milestones: readonly JobMilestone[],
        private readonly handlers: ToolHandlers,
    ) {
        super();
    }

    protected describe(): ToolDescription[] {
        return toolDescriptions(this.tools, this.milestones);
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
