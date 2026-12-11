import { parseArgs } from 'node:util';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
    CallToolRequestSchema,
    ListToolsRequestSchema,
    type CallToolResult,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { CallPoll } from '../jobs/agent/tools-endpoint';

// `landed mcp-tools --job <id> --endpoint <url> [--mode agent|chat]`: the stdio MCP server
// `claude` starts for a job (from its tools.json). It serves the job's tools by asking the
// worker that runs the job, on 127.0.0.1 with the job's key (`LANDED_TOOLS_KEY`): an agent's
// block tools, milestones and `ask_person` (`agent`, the default), or an "Ask AI" message's
// read-only Landed tools and `suggest_change` (`chat`), where a call to a tool the worker did
// not list is refused here already. stdout is the MCP channel: nothing else is written to it.

const ToolList = z.object({
    tools: z.array(
        z.object({
            name: z.string(),
            description: z.string(),
            inputSchema: z.looseObject({ type: z.literal('object') }),
        }),
    ),
});

const CallStarted = z.object({ id: z.string() });

export async function runMcpTools(
    argv: readonly string[],
    env: Readonly<Record<string, string | undefined>>,
    version: string,
): Promise<number> {
    let values: { job?: string; endpoint?: string; mode?: string };
    try {
        ({ values } = parseArgs({
            args: [...argv],
            options: {
                job: { type: 'string' },
                endpoint: { type: 'string' },
                mode: { type: 'string', default: 'agent' },
            },
            strict: true,
        }));
    } catch (error) {
        process.stderr.write(`✗ ${error instanceof Error ? error.message : String(error)}\n`);
        return 2;
    }
    const endpoint = values.endpoint ?? '';
    const key = env['LANDED_TOOLS_KEY'] ?? '';
    const chatMode = values.mode === 'chat';
    if (values.mode !== 'agent' && !chatMode) {
        process.stderr.write(`✗ Unknown mode ${values.mode ?? ''}: agent or chat.\n`);
        return 2;
    }
    if (!values.job || !/^http:\/\/127\.0\.0\.1:\d+$/.test(endpoint) || key === '') {
        process.stderr.write(
            '✗ landed mcp-tools is started by `claude` for a job of `landed worker`; it is not run by hand.\n',
        );
        return 2;
    }

    const call = async (path: string, init?: RequestInit): Promise<unknown> => {
        const response = await fetch(`${endpoint}${path}`, {
            ...init,
            headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        });
        if (!response.ok)
            throw new Error(`The worker answered ${path} with HTTP ${response.status}.`);
        return response.json() as Promise<unknown>;
    };

    const server = new Server({ name: 'landed', version }, { capabilities: { tools: {} } });
    /** The tools the worker listed; in chat mode, only these may be called. */
    let listed: ReadonlySet<string> | null = null;
    const listTools = async () => {
        const list = ToolList.parse(await call('/tools'));
        listed = new Set(list.tools.map(({ name }) => name));
        return list.tools;
    };
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: await listTools() }));
    server.setRequestHandler(
        CallToolRequestSchema,
        async (request, extra): Promise<CallToolResult> => {
            try {
                if (chatMode) {
                    const known = listed ?? new Set((await listTools()).map(({ name }) => name));
                    if (!known.has(request.params.name)) {
                        throw new Error(`There is no tool ${request.params.name}.`);
                    }
                }
                const started = CallStarted.parse(
                    await call('/calls', {
                        method: 'POST',
                        body: JSON.stringify({
                            name: request.params.name,
                            arguments: request.params.arguments ?? {},
                        }),
                    }),
                );
                const progressToken = request.params._meta?.progressToken;
                for (let polls = 1; ; polls += 1) {
                    if (extra.signal.aborted) throw new Error('The call was cancelled.');
                    const poll = CallPoll.parse(await call(`/calls/${started.id}`));
                    if (poll.done) {
                        return {
                            content: [{ type: 'text', text: poll.text }],
                            isError: poll.isError,
                        };
                    }
                    // Still at work (a person may take hours): say so, so the call is not idle.
                    if (progressToken !== undefined) {
                        await extra.sendNotification({
                            method: 'notifications/progress',
                            params: { progressToken, progress: polls, message: 'Still waiting' },
                        });
                    }
                }
            } catch (error) {
                return {
                    content: [
                        {
                            type: 'text',
                            text: error instanceof Error ? error.message : String(error),
                        },
                    ],
                    isError: true,
                };
            }
        },
    );

    const closed = new Promise<void>((resolve) => {
        server.onclose = () => resolve();
    });
    await server.connect(new StdioServerTransport());
    process.stdin.on('end', () => void server.close());
    await closed;
    return 0;
}
