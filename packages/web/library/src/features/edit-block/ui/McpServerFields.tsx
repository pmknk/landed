import { McpTransport, mcpInputNameOf, type BlockInput, type McpToolInfo } from '@landed/contracts';
import { Field, Input, SegmentedControl } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { ListToolsButton } from '../../../entities/test-run';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { CODE_TEXTAREA } from '../../../shared/ui/text-styles';
import type { BlockDraft, BlockErrors } from '../model/block-draft';
import { HeadersField } from './HeadersField';

export interface McpServerFieldsProps {
    readonly workspaceId: string;
    readonly mcp: BlockDraft['mcp'];
    readonly onChange: (mcp: BlockDraft['mcp']) => void;
    /** A tool picked from "List tools": its arguments become the block's inputs. */
    readonly onInputs: (inputs: BlockInput[]) => void;
    readonly readOnly: boolean;
    readonly errors: BlockErrors;
}

/** The inputs a tool's input schema asks for: each argument, required when the schema says so. */
function inputsOf(tool: McpToolInfo): BlockInput[] {
    const properties = tool.inputSchema['properties'];
    const required = tool.inputSchema['required'];
    const needed = new Set(Array.isArray(required) ? required.map(String) : []);
    if (typeof properties !== 'object' || properties === null || Array.isArray(properties)) {
        return [];
    }
    return Object.entries(properties).map(([name, schema]) => {
        const description =
            typeof schema === 'object' &&
            schema !== null &&
            !Array.isArray(schema) &&
            typeof schema['description'] === 'string'
                ? schema['description'].slice(0, 300)
                : '';
        return { name: mcpInputNameOf(name), description, required: needed.has(name) };
    });
}

/**
 * An MCP block's server and tool: the server's name, how it is reached — a command with its
 * arguments (stdio) or a URL (http) — its env variables or headers (each may read a worker
 * secret), the tool's name with "List tools" to pick it from the server, and the time limit.
 */
export function McpServerFields({
    workspaceId,
    mcp,
    onChange,
    onInputs,
    readOnly,
    errors,
}: McpServerFieldsProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const server = mcp.server;
    const setServer = (next: Partial<BlockDraft['mcp']['server']>) =>
        onChange({ ...mcp, server: { ...server, ...next } });
    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-start gap-4">
                <Field
                    label={t('mcp.serverName')}
                    description={t('mcp.serverNameHint')}
                    error={errors['server.name']}
                    className="w-56"
                >
                    <Input
                        value={server.name}
                        readOnly={readOnly}
                        autoComplete="off"
                        spellCheck={false}
                        className="font-mono"
                        onChange={(event) => setServer({ name: event.target.value })}
                    />
                </Field>
                <SegmentedControl
                    legend={t('mcp.transport')}
                    value={server.transport}
                    onValueChange={(transport) =>
                        setServer({ transport: McpTransport.parse(transport) })
                    }
                    options={McpTransport.options.map((transport) => ({
                        value: transport,
                        label: t(`mcp.transports.${transport}`),
                        disabled: readOnly && transport !== server.transport,
                    }))}
                />
            </div>
            {server.transport === 'stdio' ? (
                <>
                    <Field
                        label={t('mcp.command')}
                        description={t('mcp.commandHint')}
                        error={errors['server.command']}
                    >
                        <Input
                            value={server.command}
                            readOnly={readOnly}
                            autoComplete="off"
                            spellCheck={false}
                            className="font-mono"
                            onChange={(event) => setServer({ command: event.target.value })}
                        />
                    </Field>
                    <Field
                        label={t('mcp.args')}
                        description={t('mcp.argsHint')}
                        error={errors['server.args']}
                    >
                        <textarea
                            rows={2}
                            value={server.args.join('\n')}
                            readOnly={readOnly}
                            spellCheck={false}
                            className={CODE_TEXTAREA}
                            onChange={(event) =>
                                setServer({
                                    args:
                                        event.target.value === ''
                                            ? []
                                            : event.target.value.split('\n'),
                                })
                            }
                        />
                    </Field>
                    <div className="flex flex-col gap-1.5">
                        <h3 className="font-medium">{t('mcp.env')}</h3>
                        <HeadersField
                            headers={server.env}
                            onChange={(env) => setServer({ env })}
                            readOnly={readOnly}
                            errors={errors}
                            errorPath="server.env"
                            what="env"
                        />
                    </div>
                </>
            ) : (
                <>
                    <Field label={t('mcp.url')} error={errors['server.url']}>
                        <Input
                            value={server.url}
                            readOnly={readOnly}
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="https://mcp.example.com/mcp"
                            className="font-mono"
                            onChange={(event) => setServer({ url: event.target.value })}
                        />
                    </Field>
                    <div className="flex flex-col gap-1.5">
                        <h3 className="font-medium">{t('block.headers')}</h3>
                        <HeadersField
                            headers={server.headers}
                            onChange={(headers) => setServer({ headers })}
                            readOnly={readOnly}
                            errors={errors}
                            errorPath="server.headers"
                        />
                    </div>
                </>
            )}
            <div className="flex flex-wrap items-start gap-4">
                <Field
                    label={t('mcp.tool')}
                    description={t('mcp.toolHint')}
                    error={errors['tool']}
                    className="min-w-60 flex-1"
                >
                    <Input
                        value={mcp.tool}
                        readOnly={readOnly}
                        autoComplete="off"
                        spellCheck={false}
                        className="font-mono"
                        onChange={(event) => onChange({ ...mcp, tool: event.target.value })}
                    />
                </Field>
                <Field
                    label={t('block.timeLimit')}
                    error={errors['timeoutSeconds']}
                    className="w-32"
                >
                    <Input
                        inputMode="numeric"
                        value={mcp.timeoutSeconds}
                        readOnly={readOnly}
                        autoComplete="off"
                        onChange={(event) =>
                            onChange({ ...mcp, timeoutSeconds: event.target.value })
                        }
                    />
                </Field>
            </div>
            {!readOnly && (
                <ListToolsButton
                    workspaceId={workspaceId}
                    server={server}
                    onPick={(tool) => {
                        onChange({ ...mcp, tool: tool.name });
                        onInputs(inputsOf(tool));
                    }}
                />
            )}
        </div>
    );
}
