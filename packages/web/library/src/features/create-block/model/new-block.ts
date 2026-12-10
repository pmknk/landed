import {
    DEFAULT_SUBPIPELINE_TOOL_SECONDS,
    INPUT_OUTPUT_KEY,
    MCP_OK_OUTPUT_KEY,
    blockScriptDefaults,
    mcpServerDefaults,
    httpRequestDefaults,
    type CreateBlockInput,
    type CurlImport,
} from '@landed/contracts';

/** The names a new block gets, until the person renames it. */
export interface NewBlockNames {
    readonly name: string;
    /** The first output's label and key, e.g. "OK" / `ok`. */
    readonly okLabel: string;
}

/**
 * A new HTTP block: the request a curl command made, with the inputs its placeholders named,
 * or a blank GET; one output for any 2xx answer. Agents may call it.
 */
export function newHttpBlock(names: NewBlockNames, fromCurl: CurlImport | null): CreateBlockInput {
    return {
        kind: 'http',
        name: names.name,
        description: '',
        inputs: fromCurl?.inputs ?? [],
        usableAsTool: true,
        request: fromCurl?.request ?? httpRequestDefaults(),
        outputs: [{ key: 'ok', label: names.okLabel, when: '2xx', fields: [] }],
    };
}

/** A new Bash script block that writes `{}` to `$LANDED_OUTPUT`; exit 0 is its output. */
export function newScriptBlock(names: NewBlockNames, code: string): CreateBlockInput {
    return {
        kind: 'script',
        name: names.name,
        description: '',
        inputs: [],
        usableAsTool: true,
        script: { ...blockScriptDefaults(), code },
        outputs: [{ key: 'ok', label: names.okLabel, when: '0', fields: [] }],
    };
}

/** A new MCP block: a stdio server with no command yet and a tool to name; one output, OK. */
export function newMcpBlock(names: NewBlockNames): CreateBlockInput {
    return {
        kind: 'mcp',
        name: names.name,
        description: '',
        inputs: [],
        usableAsTool: true,
        server: mcpServerDefaults(),
        tool: 'tool',
        timeoutSeconds: 60,
        outputs: [{ key: MCP_OK_OUTPUT_KEY, label: names.okLabel, fields: [] }],
    };
}

/**
 * A new sub-pipeline: its Input node wired to one Output node, and that output ("Done") with
 * no fields yet. Agents may not call it until the person says so.
 */
export function newSubPipelineBlock(names: NewBlockNames): CreateBlockInput {
    return {
        kind: 'subpipeline',
        name: names.name,
        description: '',
        inputs: [],
        usableAsTool: false,
        toolTimeoutSeconds: DEFAULT_SUBPIPELINE_TOOL_SECONDS,
        graph: {
            nodes: [
                { id: 'input', kind: 'input', position: { x: 0, y: 0 } },
                { id: 'output-done', kind: 'output', position: { x: 0, y: 200 }, output: 'done' },
            ],
            edges: [
                {
                    id: 'input--input',
                    source: 'input',
                    sourceOutput: INPUT_OUTPUT_KEY,
                    target: 'output-done',
                    maxLoops: null,
                    returnMode: 'fresh',
                },
            ],
        },
        outputs: [{ key: 'done', label: names.okLabel, fields: [] }],
    };
}
