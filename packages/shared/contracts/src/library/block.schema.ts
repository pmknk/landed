import { z } from 'zod';

// Block contracts shared by the web app and the API. A block is a reusable pipeline piece: an
// HTTP request or a script that runs on a worker, with named inputs and outputs. A block can be
// put on a pipeline map or given to an agent as a tool. For now it is configuration only.
// Secret values never reach Landed: a block names the worker secrets it reads, nothing more.
// Schemas set no messages: every refusal is identified by its zod issue code, path and params.

export const BlockId = z.uuid();
export type BlockId = z.infer<typeof BlockId>;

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

/** What a block does: call an HTTP API, or run a script on the worker. */
export const BlockKind = z.enum(['http', 'script']);
export type BlockKind = z.infer<typeof BlockKind>;

/**
 * A name a block's caller and its request or script use: an input's (`{sha}` in a request,
 * `$LANDED_IN_SHA` in a script), an output's key or an output field's. Lower-case letters,
 * digits and underscores, starting with a letter.
 */
export const BlockName = z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[a-z][a-z0-9_]*$/);
export type BlockName = z.infer<typeof BlockName>;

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

/** The rules across fields: names once, `failed` kept for the built-in output, a script. */
function checkBlock(
    block: z.infer<z.ZodObject<typeof httpShape>> | z.infer<z.ZodObject<typeof scriptShape>>,
    ctx: z.RefinementCtx,
): void {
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
    if (block.kind === BlockKind.enum.http) {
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
    } else if (block.script.language === ScriptLanguage.enum['repo-file']) {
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
}

/** An HTTP block's settings. */
export const HttpBlockSettings = z.object(httpShape);
export type HttpBlockSettings = z.infer<typeof HttpBlockSettings>;

/** A script block's settings. */
export const ScriptBlockSettings = z.object(scriptShape);
export type ScriptBlockSettings = z.infer<typeof ScriptBlockSettings>;

/** Everything a person sets on a block, by its kind. */
export const BlockSettings = z
    .discriminatedUnion('kind', [HttpBlockSettings, ScriptBlockSettings])
    .superRefine(checkBlock);
export type BlockSettings = z.infer<typeof BlockSettings>;

/** One block of a workspace. */
export const Block = z.discriminatedUnion('kind', [
    z.object({ ...httpShape, ...viewShape }),
    z.object({ ...scriptShape, ...viewShape }),
]);
export type Block = z.infer<typeof Block>;
export type HttpBlock = Extract<Block, { kind: 'http' }>;
export type ScriptBlock = Extract<Block, { kind: 'script' }>;

/** `GET /api/workspaces/:workspaceId/blocks`, by name. */
export const BlockList = z.object({ blocks: z.array(Block) });
export type BlockList = z.infer<typeof BlockList>;

/** `POST /api/workspaces/:workspaceId/blocks`. */
export const CreateBlockInput = BlockSettings;
export type CreateBlockInput = z.infer<typeof CreateBlockInput>;

/**
 * `PUT /api/workspaces/:workspaceId/blocks/:blockId`: every setting, and the version the person
 * edited; a save on any other version is refused with `409`. The kind cannot change: a save of
 * the other kind is refused with `422` `BlockKindChanged`.
 */
export const UpdateBlockInput = z
    .discriminatedUnion('kind', [
        z.object({ ...httpShape, ...versionShape }),
        z.object({ ...scriptShape, ...versionShape }),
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
export function secretsOf(headers: readonly HttpHeader[]): string[] {
    const names = headers.flatMap(({ value }) => (isSecretValue(value) ? [value.secret] : []));
    return [...new Set(names)];
}

/** The `{name}` placeholders in a text, each once, in order. */
export function placeholdersOf(text: string): string[] {
    const names = [...text.matchAll(/\{([a-z][a-z0-9_]*)\}/g)].map((match) => match[1] ?? '');
    return [...new Set(names.filter((name) => name !== ''))];
}
