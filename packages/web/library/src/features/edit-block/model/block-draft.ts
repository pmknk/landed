import {
    UpdateBlockInput,
    blockScriptDefaults,
    httpRequestDefaults,
    mcpServerDefaults,
    type BlockInput,
    type McpServer,
    type WorkerBlock,
    type BlockOutputField,
    type BlockScript,
    type HttpRequest,
} from '@landed/contracts';
import { issueMessage } from '@landed/web-shell';
import type { z } from 'zod';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

/** One output as the editor holds it, for either kind: its `when` is a status or an exit code. */
export interface OutputDraft {
    readonly key: string;
    readonly label: string;
    readonly when: string;
    readonly fields: BlockOutputField[];
}

/**
 * A block's settings as the editor holds them: both kinds' settings (only its own kind's are
 * saved) and the numbers as typed, so any text can be typed.
 */
export interface BlockDraft {
    readonly kind: WorkerBlock['kind'];
    readonly name: string;
    readonly description: string;
    readonly inputs: BlockInput[];
    readonly usableAsTool: boolean;
    readonly request: Omit<HttpRequest, 'timeoutSeconds' | 'retries'> & {
        readonly timeoutSeconds: string;
        readonly retries: string;
    };
    readonly script: Omit<BlockScript, 'timeoutSeconds'> & { readonly timeoutSeconds: string };
    /** MCP blocks: the server, the tool and its time limit as typed. */
    readonly mcp: {
        readonly server: McpServer;
        readonly tool: string;
        readonly timeoutSeconds: string;
    };
    readonly outputs: OutputDraft[];
}

/** The draft a block's editor starts from. */
export function draftOf(block: WorkerBlock): BlockDraft {
    const request = block.kind === 'http' ? block.request : httpRequestDefaults();
    const script = block.kind === 'script' ? block.script : blockScriptDefaults();
    return structuredClone({
        kind: block.kind,
        name: block.name,
        description: block.description,
        inputs: block.inputs,
        usableAsTool: block.usableAsTool,
        request: {
            ...request,
            timeoutSeconds: String(request.timeoutSeconds),
            retries: String(request.retries),
        },
        script: { ...script, timeoutSeconds: String(script.timeoutSeconds) },
        mcp:
            block.kind === 'mcp'
                ? {
                      server: block.server,
                      tool: block.tool,
                      timeoutSeconds: String(block.timeoutSeconds),
                  }
                : { server: mcpServerDefaults(), tool: '', timeoutSeconds: '60' },
        outputs: block.outputs.map((output) => ({ when: '', ...output })),
    });
}

/** A typed number, or NaN for anything that is not one (the schema refuses it). */
const numberOf = (typed: string): number => (typed.trim() === '' ? Number.NaN : Number(typed));

/** An output's key from its label: `Never deployed` → `never_deployed`. */
export function outputKeyOf(label: string): string {
    const snake = label
        .normalize('NFKD')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 40);
    return /^[a-z]/.test(snake) ? snake : `out_${snake}`.replace(/_$/, '').slice(0, 40);
}

/** The block's settings the draft holds, as its kind saves them (not yet checked). */
export function settingsOf(draft: BlockDraft): Record<string, unknown> {
    const common = {
        name: draft.name,
        description: draft.description,
        inputs: draft.inputs,
        usableAsTool: draft.usableAsTool,
    };
    switch (draft.kind) {
        case 'http':
            return {
                ...common,
                kind: draft.kind,
                outputs: draft.outputs,
                request: {
                    ...draft.request,
                    timeoutSeconds: numberOf(draft.request.timeoutSeconds),
                    retries: numberOf(draft.request.retries),
                },
            };
        case 'script':
            return {
                ...common,
                kind: draft.kind,
                outputs: draft.outputs,
                script: { ...draft.script, timeoutSeconds: numberOf(draft.script.timeoutSeconds) },
            };
        case 'mcp':
            return {
                ...common,
                kind: draft.kind,
                outputs: draft.outputs.map(({ key, label, fields }) => ({ key, label, fields })),
                server: draft.mcp.server,
                tool: draft.mcp.tool,
                timeoutSeconds: numberOf(draft.mcp.timeoutSeconds),
            };
    }
}

/** The save the draft makes, checked by the schema the API checks it with. */
export function updateOf(
    draft: BlockDraft,
    version: number,
): z.ZodSafeParseResult<UpdateBlockInput> {
    return UpdateBlockInput.safeParse({ ...settingsOf(draft), version });
}

/** Errors by the dotted path of the setting they are about (`outputs.0.fields.1.source`). */
export type BlockErrors = Partial<Record<string, string>>;

/** A refusal's path and code, from zod or from the API's `422`. */
interface Refusal {
    readonly path: readonly PropertyKey[];
    readonly code: string;
    readonly reason?: string;
}

/** The control a list-level refusal is shown at: a repeated input at its name, and so on. */
const AT_FIELD: Record<string, string> = {
    duplicateInput: 'name',
    duplicateOutput: 'label',
    duplicateField: 'name',
    reservedOutput: '',
};

/**
 * The first refusal of each setting, as a message at `library:errors.block.<setting>.<code>`,
 * the setting being the path's last name (`url`, `source`…) and a custom refusal named by its
 * reason (`duplicateInput`…).
 */
export function blockErrorsOf(refusals: readonly Refusal[]): BlockErrors {
    const errors: BlockErrors = {};
    for (const { path, code, reason } of refusals) {
        const parts = path.map(String);
        const at = reason === undefined ? undefined : AT_FIELD[reason];
        if (at) parts.push(at);
        // A reserved output key is shown at its label, the control the key comes from.
        if (reason === 'reservedOutput') parts.splice(-1, 1, 'label');
        const key = parts.join('.');
        const setting = [...parts].reverse().find((part) => !/^\d+$/.test(part)) ?? 'block';
        if (errors[key] === undefined) {
            errors[key] = issueMessage(LIBRARY_NAMESPACE, {
                path: ['block', setting],
                code: reason ?? code,
            });
        }
    }
    return errors;
}

/** The refusals of a zod error, with the reason a custom check gave. */
export function refusalsOf(error: z.ZodError): Refusal[] {
    return error.issues.map((issue) => {
        const params = issue.code === 'custom' ? issue.params : undefined;
        const reason = typeof params?.['reason'] === 'string' ? params['reason'] : undefined;
        return { path: issue.path, code: issue.code, reason };
    });
}
