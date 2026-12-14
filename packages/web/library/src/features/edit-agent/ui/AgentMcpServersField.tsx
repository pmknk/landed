import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { McpToolFilterMode, workerMissingTools, type AgentMcpServer } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Badge,
    Button,
    Checkbox,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    SegmentedControl,
} from '@landed/design-system';
import { useApiClient } from '@landed/web-shell';
import { Check, Plus, ShieldCheck, X } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
    McpServerIcon,
    McpStatusChip,
    ToolRiskChip,
    allowedToolCount,
    attachableServersOf,
    type AttachableMcpServer,
    mcpServerQueries,
    readOnlyToolNames,
    riskyAllowedTools,
    toolRiskOf,
} from '../../../entities/mcp-server';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

export interface AgentMcpServersFieldProps {
    readonly workspaceId: string;
    /** The servers it attaches, in order, with their filters. */
    readonly value: readonly AgentMcpServer[];
    readonly onChange: (value: AgentMcpServer[]) => void;
    readonly readOnly: boolean;
}

/**
 * The agent's MCP servers: one card each — the server, its tool filter (all tools, only these,
 * all but these) with the tools its last "Test connection" listed as checkboxes, each marked
 * read-only, destructive or "may change data", a "Read-only tools only" preset, and a warning
 * when tools that may change data are let through — then "Add MCP server".
 */
export function AgentMcpServersField({
    workspaceId,
    value,
    onChange,
    readOnly,
}: AgentMcpServersFieldProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const addRef = useRef<HTMLButtonElement>(null);
    const servers = useQuery(mcpServerQueries.list(api, workspaceId));
    const all = attachableServersOf(servers.data);
    const byId = new Map(all.map((server) => [server.id, server]));
    // A server from workers is attachable once an Owner or an Admin enabled it for agents.
    const notAttached = all.filter(
        (server) => !value.some(({ serverId }) => serverId === server.id),
    );
    const addable = notAttached.filter((server) => server.worker?.enabled !== false);
    const turnedOff = notAttached.filter((server) => server.worker?.enabled === false);

    const replace = (serverId: string, next: AgentMcpServer) =>
        onChange(value.map((one) => (one.serverId === serverId ? next : one)));

    return (
        <div className="flex flex-col gap-3">
            {value.length > 0 && (
                <ul className="flex flex-col gap-3">
                    {value.map((attached) => (
                        <li key={attached.serverId}>
                            <AttachedServer
                                attached={attached}
                                server={byId.get(attached.serverId)}
                                readOnly={readOnly}
                                onChange={(next) => replace(attached.serverId, next)}
                                onRemove={() => {
                                    onChange(
                                        value.filter(
                                            ({ serverId }) => serverId !== attached.serverId,
                                        ),
                                    );
                                    requestAnimationFrame(() => addRef.current?.focus());
                                }}
                            />
                        </li>
                    ))}
                </ul>
            )}
            {!readOnly && (
                <div className="flex flex-wrap items-center gap-3">
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                ref={addRef}
                                type="button"
                                variant="secondary"
                                disabled={addable.length === 0 && turnedOff.length === 0}
                            >
                                <Plus aria-hidden="true" className="size-3.5!" />
                                {t('agentMcp.add')}
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="min-w-72">
                            {addable.map((server) => {
                                const readOnlyNames = readOnlyToolNames(server);
                                return (
                                    <DropdownMenuItem
                                        key={server.id}
                                        onSelect={() =>
                                            // A new server starts with its read-only tools when
                                            // they are known: the narrowest useful access.
                                            onChange([
                                                ...value,
                                                server.tools === null
                                                    ? {
                                                          serverId: server.id,
                                                          mode: 'all',
                                                          tools: [],
                                                      }
                                                    : {
                                                          serverId: server.id,
                                                          mode: 'only',
                                                          tools: readOnlyNames,
                                                      },
                                            ])
                                        }
                                    >
                                        <McpServerIcon />
                                        <span className="font-mono">{server.name}</span>
                                        {server.worker !== undefined && (
                                            <span className="ms-auto flex items-center gap-2 text-small text-muted-foreground">
                                                {t('workerMcp.markerOn', { on: server.worker.on })}
                                                <McpStatusChip
                                                    size="xs"
                                                    status={server.worker.status}
                                                    toolCount={server.tools?.length ?? null}
                                                />
                                            </span>
                                        )}
                                    </DropdownMenuItem>
                                );
                            })}
                            {turnedOff.map((server) => (
                                <DropdownMenuItem key={server.id} disabled>
                                    <McpServerIcon />
                                    <span className="font-mono">{server.name}</span>
                                    <span className="ms-auto text-small text-muted-foreground">
                                        {t('workerMcp.notEnabledShort')}
                                    </span>
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                    {addable.length === 0 && (
                        <span className="text-small text-muted-foreground">
                            {all.length === 0 ? (
                                <>
                                    {t('agentMcp.noneYet')}{' '}
                                    <Link
                                        to="/mcp-servers"
                                        className="text-link underline underline-offset-3"
                                    >
                                        {t('agentMcp.openServers')}
                                    </Link>
                                </>
                            ) : (
                                t('agentMcp.allAdded')
                            )}
                        </span>
                    )}
                </div>
            )}
            {readOnly && value.length === 0 && (
                <p className="text-small text-muted-foreground">{t('agentMcp.none')}</p>
            )}
        </div>
    );
}

interface AttachedServerProps {
    readonly attached: AgentMcpServer;
    readonly server: AttachableMcpServer | undefined;
    readonly readOnly: boolean;
    readonly onChange: (next: AgentMcpServer) => void;
    readonly onRemove: () => void;
}

function AttachedServer({ attached, server, readOnly, onChange, onRemove }: AttachedServerProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const tools = server?.tools ?? null;
    const name = server?.name ?? t('agentMcp.deleted');
    const count = allowedToolCount(attached, server);
    const risky = riskyAllowedTools(attached, server);
    const readOnlyNames = server === undefined ? [] : readOnlyToolNames(server);
    const onlyReadOnly =
        attached.mode === 'only' &&
        attached.tools.length === readOnlyNames.length &&
        readOnlyNames.every((tool) => attached.tools.includes(tool));
    const toggle = (tool: string, on: boolean) =>
        onChange({
            ...attached,
            tools: on ? [...attached.tools, tool] : attached.tools.filter((one) => one !== tool),
        });

    return (
        <section
            aria-label={name}
            className="flex flex-col gap-3 rounded-box border border-line px-3.5 py-3"
        >
            <div className="flex flex-wrap items-center gap-3">
                <McpServerIcon />
                <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-mono font-semibold [overflow-wrap:anywhere]">
                        {server === undefined ? (
                            name
                        ) : server.worker !== undefined ? (
                            <Link
                                to="/mcp-servers"
                                hash="from-workers"
                                className="text-foreground underline-offset-3 hover:underline"
                            >
                                {name}
                            </Link>
                        ) : (
                            <Link
                                to="/mcp-servers/$serverId"
                                params={{ serverId: server.id }}
                                className="text-foreground underline-offset-3 hover:underline"
                            >
                                {name}
                            </Link>
                        )}
                    </span>
                    {server !== undefined && server.description !== '' && (
                        <span className="line-clamp-1 text-small text-muted-foreground">
                            {server.description}
                        </span>
                    )}
                    {server?.worker !== undefined && (
                        <span className="text-small text-muted-foreground">
                            {t('workerMcp.fromWorker', { on: server.worker.on })}
                            {!server.worker.enabled && ` · ${t('workerMcp.notEnabledShort')}`}
                        </span>
                    )}
                </span>
                {server?.worker !== undefined && (
                    <>
                        <Badge variant="neutral">{t('workerMcp.marker')}</Badge>
                        <McpStatusChip
                            status={server.worker.status}
                            // A count only when every worker has as many tools (else per worker).
                            toolCount={
                                new Set(server.worker.hosts.map(({ toolCount }) => toolCount))
                                    .size === 1
                                    ? (server.worker.hosts[0]?.toolCount ?? null)
                                    : null
                            }
                            reason={
                                server.worker.hosts.find(({ status }) => status === 'failed')
                                    ?.statusReason ?? null
                            }
                        />
                    </>
                )}
                <Badge variant="info">
                    {attached.mode === 'all' && count === null
                        ? t('mcpServer.filterAll')
                        : t('mcpServer.toolCount', { count: count ?? attached.tools.length })}
                </Badge>
                {!readOnly && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t('remove', { name })}
                        className="size-8 p-0 text-muted-foreground"
                        onClick={onRemove}
                    >
                        <X aria-hidden="true" />
                    </Button>
                )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
                <SegmentedControl
                    legend={t('agentMcp.filter')}
                    legendHidden
                    value={attached.mode}
                    onValueChange={(mode) =>
                        onChange({
                            ...attached,
                            mode: McpToolFilterMode.parse(mode),
                            // "Only" and "All but" mean opposite lists: start each empty.
                            tools: mode === attached.mode ? attached.tools : [],
                        })
                    }
                    options={McpToolFilterMode.options.map((mode) => ({
                        value: mode,
                        label: t(`agentMcp.modes.${mode}`),
                        disabled: readOnly && mode !== attached.mode,
                    }))}
                />
                {!readOnly && tools !== null && readOnlyNames.length > 0 && (
                    // A toggle that shows when the read-only filter is applied (pressed), rather
                    // than a greyed-out button that looks unavailable.
                    <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        aria-pressed={onlyReadOnly}
                        className={
                            onlyReadOnly
                                ? 'border-ok-text/40 bg-ok-bg text-ok-text hover:bg-ok-bg'
                                : undefined
                        }
                        onClick={() => {
                            if (!onlyReadOnly) {
                                onChange({ ...attached, mode: 'only', tools: readOnlyNames });
                            }
                        }}
                    >
                        <ShieldCheck aria-hidden="true" className="size-3.5!" />
                        {t('agentMcp.readOnlyPreset')}
                        {onlyReadOnly && <Check aria-hidden="true" className="size-3.5!" />}
                    </Button>
                )}
            </div>
            {attached.mode !== 'all' &&
                (tools === null ? (
                    <p className="text-small text-muted-foreground">{t('agentMcp.untested')}</p>
                ) : (
                    <fieldset className="flex flex-col gap-1">
                        <legend className="mb-1 text-small text-muted-foreground">
                            {attached.mode === 'only'
                                ? t('agentMcp.pickOnly')
                                : t('agentMcp.pickExclude')}
                        </legend>
                        <ul className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                            {tools.map((tool) => (
                                <li
                                    key={tool.name}
                                    className="flex flex-wrap items-center gap-x-2 gap-y-0.5"
                                >
                                    <Checkbox
                                        label={
                                            <span className="font-mono text-mono-sm">
                                                {tool.name}
                                            </span>
                                        }
                                        checked={attached.tools.includes(tool.name)}
                                        disabled={readOnly}
                                        onChange={(event) =>
                                            toggle(tool.name, event.target.checked)
                                        }
                                    />
                                    <ToolRiskChip
                                        risk={toolRiskOf(tool, server?.readOnlyTools ?? [])}
                                    />
                                </li>
                            ))}
                        </ul>
                    </fieldset>
                ))}
            {attached.mode === 'all' && tools === null && (
                <p className="text-small text-muted-foreground">{t('agentMcp.allUntested')}</p>
            )}
            {server?.worker !== undefined && (
                <WorkerHostsNote attached={attached} worker={server.worker} name={name} />
            )}
            {risky.length > 0 && (
                <Alert variant="warn">
                    <AlertDescription>
                        {t('agentMcp.riskyWarning', {
                            count: risky.length,
                            names: risky.join(', '),
                        })}
                    </AlertDescription>
                </Alert>
            )}
        </section>
    );
}

/**
 * A server from workers in the agent editor: which worker has which tools (workers may have
 * different versions of it), a warning for each worker where it is not connected (runs there
 * won't have its tools) and for each worker that lacks a tool an "only these tools" filter
 * names.
 */
function WorkerHostsNote({
    attached,
    worker,
    name,
}: {
    readonly attached: AgentMcpServer;
    readonly worker: NonNullable<AttachableMcpServer['worker']>;
    readonly name: string;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const notConnected = worker.hosts.filter(
        ({ status }) => status === 'failed' || status === 'needsSignIn',
    );
    const missing = workerMissingTools(attached, worker.hosts);
    return (
        <div className="flex flex-col gap-2">
            {worker.hosts.length > 0 && (
                <ul
                    aria-label={t('agentMcp.byWorker', { name })}
                    className="flex flex-col gap-1 text-small"
                >
                    {worker.hosts.map((host) => (
                        <li
                            key={`${host.workerId}-${host.scope}`}
                            className="flex flex-wrap items-center gap-x-2 gap-y-1"
                        >
                            <span className="font-semibold">{host.workerName}</span>
                            <McpStatusChip
                                size="xs"
                                status={
                                    host.checking && host.status === 'unchecked'
                                        ? 'checking'
                                        : host.status
                                }
                                toolCount={host.toolCount}
                                reason={host.statusReason}
                            />
                            {host.tools !== null && host.tools.length > 0 && (
                                <span className="font-mono text-mono-sm text-muted-foreground [overflow-wrap:anywhere]">
                                    {host.tools.map((tool) => tool.name).join(', ')}
                                </span>
                            )}
                        </li>
                    ))}
                </ul>
            )}
            {notConnected.map((host) => (
                <Alert key={`nc-${host.workerId}-${host.scope}`} variant="warn">
                    <AlertDescription>
                        {t(
                            host.status === 'needsSignIn'
                                ? 'agentMcp.notConnectedSignIn'
                                : 'agentMcp.notConnectedFailed',
                            {
                                name,
                                worker: host.workerName,
                                reason: host.statusReason ?? '',
                            },
                        )}
                    </AlertDescription>
                </Alert>
            ))}
            {missing.map((one) => (
                <Alert key={`missing-${one.workerName}`} variant="warn">
                    <AlertDescription>
                        {t('agentMcp.missingOnWorker', {
                            count: one.missing.length,
                            names: one.missing.join(', '),
                            worker: one.workerName,
                        })}
                    </AlertDescription>
                </Alert>
            ))}
        </div>
    );
}
