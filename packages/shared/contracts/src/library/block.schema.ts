import { z } from 'zod';
import { PipelineGraph } from '../pipeline/pipeline.schema';
import { BlockId, BlockName } from './block-base';

// Block contracts shared by the web app and the API. A block is a reusable pipeline piece: an
// HTTP request, a script, a tool of an MCP server (all three run on a worker), or a
// sub-pipeline (blocks in a fixed order, with conditions), with named inputs and outputs. A
// block can be put on a pipeline map or given to an agent as a tool. Secret values never reach
// Landed: a block names the worker secrets it reads, nothing more.
// Schemas set no messages: every refusal is identified by its zod issue code, path and params.

export { BlockId, BlockName };

/** The longest block name, counted after trimming. */
export const MAX_BLOCK_NAME_LENGTH = 60;
/** The longest "when to use it", counted after trimming. */
export const MAX_BLOCK_DESCRIPTION_LENGTH = 1024;
/** How many inputs, outputs, fields of one output or headers a block may have, each. */
export const MAX_BLOCK_LIST_LENGTH = 30;
/** The longest URL, header value, JSONPath or repository path. */
export const MAX_BLOCK_LINE_LENGTH = 2000;
/** The longest request body or script, in characters. */
export const MAX_BLOCK_TEXT_LENGTH = 100_000;
/** The longest time limit of an HTTP request, in seconds. */
export const MAX_HTTP_TIMEOUT_SECONDS = 600;
/** The longest time limit of a script, in seconds. */
export const MAX_SCRIPT_TIMEOUT_SECONDS = 3600;
/** The most retries of an HTTP request. */
export const MAX_HTTP_RETRIES = 5;

/** The longest time limit of an MCP tool call, in seconds. */
export const MAX_MCP_TIMEOUT_SECONDS = 3600;
/** The longest a sub-pipeline an agent calls as a tool may take, in seconds. */
export const MAX_SUBPIPELINE_TOOL_SECONDS = 3600;
/** How long an agent waits for a sub-pipeline it calls as a tool, when it is made. */
export const DEFAULT_SUBPIPELINE_TOOL_SECONDS = 600;

/**
 * What a block does: call an HTTP API, run a script on the worker, call a tool of an MCP
 * server on the worker, or run a sub-pipeline of blocks.
 */
export const BlockKind = z.enum(['http', 'script', 'mcp', 'subpipeline']);
export type BlockKind = z.infer<typeof BlockKind>;

/**
 * A worker secret's name, as `landed secret set <NAME>` sets it: upper-case letters, digits and
 * underscores, starting with a letter.
 */
export const SecretName = z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Z][A-Z0-9_]*$/);
export type SecretName = z.infer<typeof SecretName>;

/** The key of the output every block has: any other answer, a time-out or no answer. */
export const FAILED_OUTPUT_KEY = 'failed';

/** One input: its name, what the caller should pass, and whether it must be passed. */
export const BlockInput = z.object({
    name: BlockName,
    description: z.string().trim().max(300),
    required: z.boolean(),
});
export type BlockInput = z.infer<typeof BlockInput>;

/**
 * One field of an output: its name and where its value comes from — a JSONPath into the answer
 * (`$.items[0].id`) for an HTTP block, a key of the JSON the script wrote for a script block.
 */
export const BlockOutputField = z.object({
    name: BlockName,
    source: z.string().trim().min(1).max(MAX_BLOCK_LINE_LENGTH),
});
export type BlockOutputField = z.infer<typeof BlockOutputField>;

/** The status codes an HTTP output is picked by: one code (`404`) or a class (`2xx`). */
export const HttpStatusMatch = z
    .string()
    .trim()
    .regex(/^[1-5](?:xx|[0-9]{2})$/);
export type HttpStatusMatch = z.infer<typeof HttpStatusMatch>;

/** The exit codes a script output is picked by: one code (`0` to `255`) or `other`. */
export const ExitCodeMatch = z
    .string()
    .trim()
    .regex(/^(?:other|[0-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-5])$/);
export type ExitCodeMatch = z.infer<typeof ExitCodeMatch>;

const outputShape = {
    /** How the caller and the map refer to it; never `failed`, the built-in output's. */
    key: BlockName,
    /** What the map shows ("Found"). */
    label: z.string().trim().min(1).max(40),
    fields: z.array(BlockOutputField).max(MAX_BLOCK_LIST_LENGTH),
};

/** An HTTP block's output, picked by the answer's status. */
export const HttpOutput = z.object({ ...outputShape, when: HttpStatusMatch });
export type HttpOutput = z.infer<typeof HttpOutput>;

/** A script block's output, picked by the script's exit code. */
export const ScriptOutput = z.object({ ...outputShape, when: ExitCodeMatch });
export type ScriptOutput = z.infer<typeof ScriptOutput>;

export const HttpMethod = z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
export type HttpMethod = z.infer<typeof HttpMethod>;

/** An HTTP header's name (RFC 9110 token). */
export const HttpHeaderName = z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/);

/**
 * A header value read from a worker secret: the worker puts `prefix` (e.g. `Bearer `) and then
 * the secret's value. Landed only knows the secret's name.
 */
export const SecretHeaderValue = z.object({
    secret: SecretName,
    prefix: z
        .string()
        .max(40)
        .regex(/^[^\r\n]*$/),
});
export type SecretHeaderValue = z.infer<typeof SecretHeaderValue>;

/** A header's value: plain text (it may hold `{input}` placeholders), or a worker secret. */
export const HttpHeaderValue = z.union([
    z
        .string()
        .max(MAX_BLOCK_LINE_LENGTH)
        .regex(/^[^\r\n]*$/),
    SecretHeaderValue,
]);
export type HttpHeaderValue = z.infer<typeof HttpHeaderValue>;

export const HttpHeader = z.object({ name: HttpHeaderName, value: HttpHeaderValue });
export type HttpHeader = z.infer<typeof HttpHeader>;

/** Whether a header's value is read from a worker secret. */
export const isSecretValue = (value: HttpHeaderValue): value is SecretHeaderValue =>
    typeof value !== 'string';

/** An HTTP block's request. The URL, headers and body may hold `{input}` placeholders. */
export const HttpRequest = z.object({
    method: HttpMethod,
    url: z
        .string()
        .trim()
        .min(1)
        .max(MAX_BLOCK_LINE_LENGTH)
        .regex(/^https?:\/\/[^\s]+$/),
    headers: z.array(HttpHeader).max(MAX_BLOCK_LIST_LENGTH),
    body: z.string().max(MAX_BLOCK_TEXT_LENGTH),
    timeoutSeconds: z.number().int().min(1).max(MAX_HTTP_TIMEOUT_SECONDS),
    retries: z.number().int().min(0).max(MAX_HTTP_RETRIES),
});
export type HttpRequest = z.infer<typeof HttpRequest>;

/** What a script is written in, or `repo-file` for a file of the project's repository. */
export const ScriptLanguage = z.enum(['bash', 'node', 'python', 'repo-file']);
export type ScriptLanguage = z.infer<typeof ScriptLanguage>;

/**
 * A script block's script. It runs on the worker, in the ticket's branch folder; its inputs
 * are environment variables (`LANDED_IN_<NAME>`), and the JSON it writes to `$LANDED_OUTPUT`
 * fills the output's fields. `code` is the script for `bash`, `node` and `python`; `path` the
 * repository file for `repo-file`.
 */
export const BlockScript = z.object({
    language: ScriptLanguage,
    code: z.string().max(MAX_BLOCK_TEXT_LENGTH),
    path: z
        .string()
        .trim()
        .max(500)
        .regex(/^(?:(?!\/)(?!.*\/\/)[A-Za-z0-9._ /-]*)$/)
        .refine((path) => path.split('/').every((part) => part !== '..')),
    timeoutSeconds: z.number().int().min(1).max(MAX_SCRIPT_TIMEOUT_SECONDS),
});
export type BlockScript = z.infer<typeof BlockScript>;

/** How an MCP server is reached: a command the worker starts (`stdio`), or a URL (`http`). */
export const McpTransport = z.enum(['stdio', 'http']);
export type McpTransport = z.infer<typeof McpTransport>;

/**
 * An MCP server's name, as `claude` knows its tools: `mcp__<server>__<tool>`. Lower-case letters,
 * digits and single hyphens, starting with a letter; never `landed`, Landed's own server.
 */
export const McpServerName = z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[a-z](?:[a-z0-9]|-(?=[a-z0-9]))*$/);
export type McpServerName = z.infer<typeof McpServerName>;

/** The server name Landed's own tools server has; no MCP block may take it. */
export const RESERVED_MCP_SERVER = 'landed';

/** A tool's name on its MCP server. */
export const McpToolName = z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_.-]+$/);
export type McpToolName = z.infer<typeof McpToolName>;

/** An environment variable a `stdio` server is started with. */
export const McpEnvVar = z.object({
    name: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .regex(/^[A-Za-z_][A-Za-z0-9_]*$/),
    value: HttpHeaderValue,
});
export type McpEnvVar = z.infer<typeof McpEnvVar>;

/**
 * An MCP server on the worker: a command and its arguments started with `env` (`stdio`), or a
 * URL called with `headers` (`http`). Env values and headers may read worker secrets by name.
 */
export const McpServer = z.object({
    name: McpServerName,
    transport: McpTransport,
    command: z.string().trim().max(MAX_BLOCK_LINE_LENGTH),
    args: z.array(z.string().max(MAX_BLOCK_LINE_LENGTH)).max(MAX_BLOCK_LIST_LENGTH),
    url: z.string().trim().max(MAX_BLOCK_LINE_LENGTH),
    env: z.array(McpEnvVar).max(MAX_BLOCK_LIST_LENGTH),
    headers: z.array(HttpHeader).max(MAX_BLOCK_LIST_LENGTH),
});
export type McpServer = z.infer<typeof McpServer>;

/** The key of an MCP block's one output, when it is made. */
export const MCP_OK_OUTPUT_KEY = 'ok';

const commonShape = {
    name: z.string().trim().min(1).max(MAX_BLOCK_NAME_LENGTH),
    /** "When to use it": an agent reads it to decide when to call the block. */
    description: z.string().trim().max(MAX_BLOCK_DESCRIPTION_LENGTH),
    inputs: z.array(BlockInput).max(MAX_BLOCK_LIST_LENGTH),
    /** Whether agents may be given it as a tool. */
    usableAsTool: z.boolean(),
};

const httpShape = {
    ...commonShape,
    kind: z.literal(BlockKind.enum.http),
    request: HttpRequest,
    outputs: z.array(HttpOutput).max(MAX_BLOCK_LIST_LENGTH),
};

const scriptShape = {
    ...commonShape,
    kind: z.literal(BlockKind.enum.script),
    script: BlockScript,
    outputs: z.array(ScriptOutput).max(MAX_BLOCK_LIST_LENGTH),
};

/** An MCP block's output: OK, with fields read by JSONPath from the tool's result. */
export const McpOutput = z.object(outputShape);
export type McpOutput = z.infer<typeof McpOutput>;

/**
 * A tool of an MCP server. Its inputs are the tool's arguments, by name; its one output (OK)
 * takes its fields by JSONPath from the result's structured content, or else from the JSON of
 * its text. Any error, a time-out or a result marked as an error is the built-in Failed.
 */
const mcpShape = {
    ...commonShape,
    kind: z.literal(BlockKind.enum.mcp),
    server: McpServer,
    tool: McpToolName,
    timeoutSeconds: z.number().int().min(1).max(MAX_MCP_TIMEOUT_SECONDS),
    outputs: z.array(McpOutput).min(1).max(1),
};

/**
 * A sub-pipeline's output: its key and label, and its fields, each read from the sub-pipeline's
 * blocks with an `@<title>.<field>` reference (or a text that holds some). Each Output node of
 * its map is one of these.
 */
export const SubPipelineOutput = z.object(outputShape);
export type SubPipelineOutput = z.infer<typeof SubPipelineOutput>;

/**
 * Blocks in a fixed order, with conditions: a map that starts at its Input node and ends at one
 * of its Output nodes. On a pipeline map it runs inline, within the ticket. An agent may call it
 * as a tool and waits for it, up to `toolTimeoutSeconds`; a sub-pipeline used as a tool then
 * holds only library blocks and conditions. The map's rules are `subPipelineProblems`.
 */
const subpipelineShape = {
    ...commonShape,
    kind: z.literal(BlockKind.enum.subpipeline),
    graph: PipelineGraph,
    toolTimeoutSeconds: z.number().int().min(1).max(MAX_SUBPIPELINE_TOOL_SECONDS),
    outputs: z.array(SubPipelineOutput).min(1).max(MAX_BLOCK_LIST_LENGTH),
};

const versionShape = { version: z.number().int().positive() };

const viewShape = {
    id: BlockId,
    /** Starts at 1 and goes up by one on every save. */
    version: z.number().int().positive(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
};

/** Each value of the list once; the issue's params name what repeats. */
function checkUnique(
    ctx: z.RefinementCtx,
    values: readonly string[],
    path: (string | number)[],
    reason: string,
): void {
    const seen = new Set<string>();
    values.forEach((value, index) => {
        if (seen.has(value)) {
            ctx.addIssue({ code: 'custom', path: [...path, index], params: { reason } });
        }
        seen.add(value);
    });
}

type AnyBlockSettings =
    | z.infer<z.ZodObject<typeof httpShape>>
    | z.infer<z.ZodObject<typeof scriptShape>>
    | z.infer<z.ZodObject<typeof mcpShape>>
    | z.infer<z.ZodObject<typeof subpipelineShape>>;

/** Every field source of the outputs starts with `$` (a JSONPath). */
function checkJsonPaths(block: AnyBlockSettings, ctx: z.RefinementCtx): void {
    block.outputs.forEach((output, index) =>
        output.fields.forEach((field, at) => {
            if (!field.source.startsWith('$')) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['outputs', index, 'fields', at, 'source'],
                    params: { reason: 'jsonPath' },
                });
            }
        }),
    );
}

/** The rules across fields: names once, `failed` kept for the built-in output, a script. */
function checkBlock(block: AnyBlockSettings, ctx: z.RefinementCtx): void {
    checkUnique(
        ctx,
        block.inputs.map(({ name }) => name),
        ['inputs'],
        'duplicateInput',
    );
    checkUnique(
        ctx,
        block.outputs.map(({ key }) => key),
        ['outputs'],
        'duplicateOutput',
    );
    block.outputs.forEach((output, index) => {
        if (output.key === FAILED_OUTPUT_KEY) {
            ctx.addIssue({
                code: 'custom',
                path: ['outputs', index, 'key'],
                params: { reason: 'reservedOutput' },
            });
        }
        checkUnique(
            ctx,
            output.fields.map(({ name }) => name),
            ['outputs', index, 'fields'],
            'duplicateField',
        );
    });
    switch (block.kind) {
        case BlockKind.enum.http:
            checkJsonPaths(block, ctx);
            return;
        case BlockKind.enum.mcp: {
            checkJsonPaths(block, ctx);
            const server = block.server;
            if (server.name === RESERVED_MCP_SERVER) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['server', 'name'],
                    params: { reason: 'reservedServer' },
                });
            }
            if (server.transport === McpTransport.enum.stdio && server.command === '') {
                ctx.addIssue({
                    code: 'custom',
                    path: ['server', 'command'],
                    params: { reason: 'commandRequired' },
                });
            }
            if (
                server.transport === McpTransport.enum.http &&
                !/^https?:\/\/[^\s]+$/.test(server.url)
            ) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['server', 'url'],
                    params: { reason: 'urlRequired' },
                });
            }
            checkUnique(
                ctx,
                server.env.map(({ name }) => name),
                ['server', 'env'],
                'duplicateEnv',
            );
            return;
        }
        case BlockKind.enum.subpipeline:
            // The map's rules need the workspace's library: `subPipelineProblems`.
            return;
        case BlockKind.enum.script:
            if (block.script.language === ScriptLanguage.enum['repo-file']) {
                if (block.script.path === '') {
                    ctx.addIssue({
                        code: 'custom',
                        path: ['script', 'path'],
                        params: { reason: 'pathRequired' },
                    });
                }
            } else if (block.script.code.trim() === '') {
                ctx.addIssue({
                    code: 'custom',
                    path: ['script', 'code'],
                    params: { reason: 'codeRequired' },
                });
            }
            return;
    }
}

/** An HTTP block's settings. */
export const HttpBlockSettings = z.object(httpShape);
export type HttpBlockSettings = z.infer<typeof HttpBlockSettings>;

/** A script block's settings. */
export const ScriptBlockSettings = z.object(scriptShape);
export type ScriptBlockSettings = z.infer<typeof ScriptBlockSettings>;

/** An MCP block's settings. */
export const McpBlockSettings = z.object(mcpShape);
export type McpBlockSettings = z.infer<typeof McpBlockSettings>;

/** A sub-pipeline's settings. */
export const SubPipelineBlockSettings = z.object(subpipelineShape);
export type SubPipelineBlockSettings = z.infer<typeof SubPipelineBlockSettings>;

/** Everything a person sets on a block, by its kind. */
export const BlockSettings = z
    .discriminatedUnion('kind', [
        HttpBlockSettings,
        ScriptBlockSettings,
        McpBlockSettings,
        SubPipelineBlockSettings,
    ])
    .superRefine(checkBlock);
export type BlockSettings = z.infer<typeof BlockSettings>;

/** One block of a workspace. */
export const Block = z.discriminatedUnion('kind', [
    z.object({ ...httpShape, ...viewShape }),
    z.object({ ...scriptShape, ...viewShape }),
    z.object({ ...mcpShape, ...viewShape }),
    z.object({ ...subpipelineShape, ...viewShape }),
]);
export type Block = z.infer<typeof Block>;
export type HttpBlock = Extract<Block, { kind: 'http' }>;
export type ScriptBlock = Extract<Block, { kind: 'script' }>;
export type McpBlock = Extract<Block, { kind: 'mcp' }>;
export type SubPipelineBlock = Extract<Block, { kind: 'subpipeline' }>;
/** The blocks a worker runs itself: HTTP, script and MCP blocks. */
export type WorkerBlock = HttpBlock | ScriptBlock | McpBlock;

/** Whether a block runs on a worker as one job (every kind but a sub-pipeline). */
export const isWorkerBlock = (block: Block): block is WorkerBlock =>
    block.kind !== BlockKind.enum.subpipeline;

/** `GET /api/workspaces/:workspaceId/blocks`, by name. */
export const BlockList = z.object({ blocks: z.array(Block) });
export type BlockList = z.infer<typeof BlockList>;

/** `POST /api/workspaces/:workspaceId/blocks`. */
export const CreateBlockInput = BlockSettings;
export type CreateBlockInput = z.infer<typeof CreateBlockInput>;

/**
 * `PUT /api/workspaces/:workspaceId/blocks/:blockId`: every setting, and the version the person
 * edited; a save on any other version is refused with `409`. The kind cannot change: a save of
 * the other kind is refused with `422` `BlockKindChanged`. A sub-pipeline whose map breaks the
 * rules is refused with `422` `InvalidSubPipeline` and its `problems`.
 */
export const UpdateBlockInput = z
    .discriminatedUnion('kind', [
        z.object({ ...httpShape, ...versionShape }),
        z.object({ ...scriptShape, ...versionShape }),
        z.object({ ...mcpShape, ...versionShape }),
        z.object({ ...subpipelineShape, ...versionShape }),
    ])
    .superRefine(checkBlock);
export type UpdateBlockInput = z.infer<typeof UpdateBlockInput>;

/** A new HTTP block's request: a GET with no headers, 30 s and no retries. */
export function httpRequestDefaults(): HttpRequest {
    return {
        method: HttpMethod.enum.GET,
        url: 'https://',
        headers: [],
        body: '',
        timeoutSeconds: 30,
        retries: 0,
    };
}

/** A new script block's script: Bash, empty, two minutes. */
export function blockScriptDefaults(): BlockScript {
    return { language: ScriptLanguage.enum.bash, code: '', path: '', timeoutSeconds: 120 };
}

/** The environment variable a script reads an input from: `LANDED_IN_<NAME>`. */
export const scriptInputVariable = (name: string): string => `LANDED_IN_${name.toUpperCase()}`;

/** The worker secrets an HTTP block's headers read, each once, in order. */
export function secretsOf(headers: readonly { readonly value: HttpHeaderValue }[]): string[] {
    const names = headers.flatMap(({ value }) => (isSecretValue(value) ? [value.secret] : []));
    return [...new Set(names)];
}

/** The worker secrets a block reads, each once, in order. */
export function blockSecretsOf(block: BlockSettings | Block): string[] {
    if (block.kind === BlockKind.enum.http) return secretsOf(block.request.headers);
    if (block.kind === BlockKind.enum.mcp) {
        return [...new Set([...secretsOf(block.server.env), ...secretsOf(block.server.headers)])];
    }
    return [];
}

/** A new MCP block's server: started with `npx`, no arguments yet. */
export function mcpServerDefaults(): McpServer {
    return {
        name: 'server',
        transport: McpTransport.enum.stdio,
        command: 'npx',
        args: [],
        url: '',
        env: [],
        headers: [],
    };
}

/** An MCP tool's name as `claude` knows it: `mcp__<server>__<tool>`. */
export const mcpToolNameOf = (server: string, tool: string): string =>
    `mcp__${server}__${tool.replace(/[^A-Za-z0-9_-]/g, '_')}`;

/** The `{name}` placeholders in a text, each once, in order. */
export function placeholdersOf(text: string): string[] {
    const names = [...text.matchAll(/\{([a-z][a-z0-9_]*)\}/g)].map((match) => match[1] ?? '');
    return [...new Set(names.filter((name) => name !== ''))];
}

/**
 * The input name a tool argument gets on an MCP block: `issueKey` and `issue-key` become
 * `issue_key`. The worker passes each input as the argument whose name maps to it.
 */
export function mcpInputNameOf(argument: string): string {
    const snake = argument
        .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 40);
    return /^[a-z]/.test(snake) ? snake : `arg_${snake}`.slice(0, 40);
}
