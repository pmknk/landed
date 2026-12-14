import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
    WorkerMcpServerItem,
    mcpTemplateOf,
    workerMcpHostsText,
    workerMcpOverallStatus,
    type Agent,
    type WorkerMcpHost,
} from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    AlertTitle,
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    Badge,
    Button,
} from '@landed/design-system';
import { useApiClient } from '@landed/web-shell';
import { KeyRound, RefreshCw, Server } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    MCP_SERVER_QUERY_ROOT,
    McpServerIcon,
    McpStatusChip,
    ToolRiskChip,
    mcpServersPath,
    toolRiskOf,
} from '../../../entities/mcp-server';
import { memoryTimeAgo } from '../../../entities/memory';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

/** What "Set up with an API token…" opens: the matching template (if any), and a name. */
export interface TokenSetUp {
    readonly templateId: string | null;
    readonly serverName: string;
}

export interface WorkerMcpServersSectionProps {
    readonly workspaceId: string;
    readonly servers: readonly WorkerMcpServerItem[];
    readonly agents: readonly Agent[];
    readonly canEdit: boolean;
    /** Opens the new server dialog at a template (or its gallery), its name prefilled. */
    readonly onSetUpWithToken: (setUp: TokenSetUp) => void;
}

/**
 * "From workers": the MCP servers Claude Code itself has on the workers' machines (`claude mcp
 * add`), as the workers report them — names, scopes, each worker's check and its own tools;
 * their commands, URLs and keys stay on the machines. Each worker that has a server is a row
 * with its status chip (connected with N tools, needs browser sign-in, failed: why, checking),
 * when it was checked and its tools. A server that needs a browser sign-in gets an explainer
 * and "Set up with an API token…" (the matching template). Off for agents until an Owner or an
 * Admin enables one (a confirm says it is code Landed does not know, and warns when it is not
 * connected); "Re-check" asks its workers to check it again; "Refresh" asks every worker to
 * read its config again and check every server.
 */
export function WorkerMcpServersSection({
    workspaceId,
    servers,
    agents,
    canEdit,
    onSetUpWithToken,
}: WorkerMcpServersSectionProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const queryClient = useQueryClient();
    const invalidate = () => queryClient.invalidateQueries({ queryKey: MCP_SERVER_QUERY_ROOT });
    const refresh = useMutation({
        mutationFn: () => api.post(`${mcpServersPath(workspaceId)}/from-workers/refresh`, {}),
        onSuccess: () => {
            void invalidate();
            // Workers ask every 20 s and check each server (20 s at most); look again after.
            setTimeout(() => void invalidate(), 25_000);
            setTimeout(() => void invalidate(), 50_000);
        },
    });

    return (
        <section
            aria-labelledby="from-workers-heading"
            id="from-workers"
            className="flex flex-col gap-3"
        >
            <div className="flex flex-wrap items-end gap-3">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <h2 id="from-workers-heading" className="text-h2">
                        {t('workerMcp.heading')}
                    </h2>
                    <p className="max-w-[46rem] text-small text-muted-foreground">
                        {t('workerMcp.intro')}
                    </p>
                </div>
                {canEdit && (
                    <Button
                        type="button"
                        variant="secondary"
                        loading={refresh.isPending}
                        onClick={() => refresh.mutate()}
                    >
                        <RefreshCw aria-hidden="true" className="size-3.5!" />
                        {refresh.isSuccess ? t('workerMcp.refreshAsked') : t('workerMcp.refresh')}
                    </Button>
                )}
            </div>
            {servers.length === 0 ? (
                <p className="rounded-panel border border-dashed border-line-3 p-4 text-small text-muted-foreground">
                    {t('workerMcp.empty')}
                </p>
            ) : (
                <ul className="flex flex-col divide-y divide-line rounded-panel border border-line bg-background">
                    {servers.map((server) => (
                        <li key={server.id}>
                            <WorkerServerRow
                                workspaceId={workspaceId}
                                server={server}
                                usedBy={agents.filter((agent) =>
                                    agent.mcpServers.some(({ serverId }) => serverId === server.id),
                                )}
                                canEdit={canEdit}
                                onChanged={() => void invalidate()}
                                onSetUpWithToken={onSetUpWithToken}
                            />
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}

function WorkerServerRow({
    workspaceId,
    server,
    usedBy,
    canEdit,
    onChanged,
    onSetUpWithToken,
}: {
    readonly workspaceId: string;
    readonly server: WorkerMcpServerItem;
    readonly usedBy: readonly Agent[];
    readonly canEdit: boolean;
    readonly onChanged: () => void;
    readonly onSetUpWithToken: (setUp: TokenSetUp) => void;
}) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const [confirming, setConfirming] = useState(false);
    const [asked, setAsked] = useState(false);
    const path = `${mcpServersPath(workspaceId)}/from-workers/${encodeURIComponent(server.id)}`;
    const setEnabled = useMutation({
        mutationFn: (enabled: boolean) =>
            api.put(`${path}/enabled`, { enabled }, WorkerMcpServerItem),
        onSuccess: () => {
            setConfirming(false);
            onChanged();
        },
    });
    const recheck = useMutation({
        mutationFn: () => api.post(`${path}/list-tools`, {}),
        onSuccess: () => {
            setAsked(true);
            onChanged();
            // Workers ask every 20 s; a check takes up to 20 s more.
            setTimeout(onChanged, 25_000);
            setTimeout(onChanged, 45_000);
        },
    });
    const gone = server.hosts.length === 0;
    const overall = workerMcpOverallStatus(server.hosts);
    const signInHosts = server.hosts.filter(({ status }) => status === 'needsSignIn');
    const template =
        mcpTemplateOf(
            signInHosts.find(({ suggestedTemplate }) => suggestedTemplate !== null)
                ?.suggestedTemplate ?? null,
        ) ?? null;
    const readyTemplate =
        template === null
            ? null
            : template.support === 'ready'
              ? template
              : (mcpTemplateOf(template.alternative ?? null) ?? null);
    return (
        <div className="flex flex-col gap-3 px-4 py-3">
            <div className="flex flex-wrap items-center gap-3">
                <McpServerIcon />
                <div className="flex min-w-0 flex-1 flex-col">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-mono font-semibold">{server.name}</span>
                        <span className="text-small text-text-2">
                            {gone
                                ? t('workerMcp.onNoWorker')
                                : t('workerMcp.on', { on: workerMcpHostsText(server.hosts) })}
                        </span>
                    </span>
                    <span className="text-small text-muted-foreground">
                        {t('workerMcp.lastSeen', {
                            when: memoryTimeAgo(server.lastSeenAt, i18n.language),
                        })}
                        {server.enabled && server.enabledBy !== null && server.enabledAt !== null
                            ? ` · ${t('workerMcp.enabledBy', {
                                  name: server.enabledBy,
                                  when: memoryTimeAgo(server.enabledAt, i18n.language),
                              })}`
                            : ''}
                        {usedBy.length > 0
                            ? ` · ${t('mcpServers.usedBy', {
                                  count: usedBy.length,
                                  names: usedBy.map(({ name }) => name).join(', '),
                              })}`
                            : ''}
                    </span>
                </div>
                <span className="flex flex-wrap items-center gap-1.5">
                    {[...new Set(server.hosts.map(({ transport }) => transport))].map((one) => (
                        <Badge key={one}>
                            <Server aria-hidden="true" className="size-3" />
                            {one}
                        </Badge>
                    ))}
                    <Badge variant={server.enabled ? 'ok' : 'neutral'}>
                        {server.enabled ? t('workerMcp.enabled') : t('workerMcp.notEnabled')}
                    </Badge>
                </span>
                {canEdit && (
                    <span className="flex flex-wrap items-center gap-2">
                        <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={gone}
                            loading={recheck.isPending}
                            onClick={() => recheck.mutate()}
                        >
                            <RefreshCw aria-hidden="true" className="size-3.5!" />
                            {asked && server.hosts.some(({ checking }) => checking)
                                ? t('workerMcp.recheckAsked')
                                : t('workerMcp.recheck')}
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            loading={setEnabled.isPending && !confirming}
                            onClick={() =>
                                server.enabled ? setEnabled.mutate(false) : setConfirming(true)
                            }
                        >
                            {server.enabled ? t('workerMcp.disable') : t('workerMcp.enable')}
                        </Button>
                    </span>
                )}
            </div>
            {!gone && (
                <ul
                    aria-label={t('workerMcp.perWorker', { name: server.name })}
                    className="flex flex-col divide-y divide-line rounded-box border border-line"
                >
                    {server.hosts.map((host) => (
                        <li key={`${host.workerId}-${host.scope}`}>
                            <HostRow host={host} readOnlyTools={server.readOnlyTools} />
                        </li>
                    ))}
                </ul>
            )}
            {signInHosts.length > 0 && (
                <Alert variant="warn">
                    <AlertTitle>{t('workerMcp.signIn.title', { name: server.name })}</AlertTitle>
                    <AlertDescription className="flex flex-col items-start gap-2">
                        <span>{t('workerMcp.signIn.text')}</span>
                        {signInHosts.map((host) => (
                            <span key={`${host.workerId}-${host.scope}`} className="text-small">
                                {t(`workerMcp.signIn.state.${host.signIn ?? 'unknown'}`, {
                                    worker: host.workerName,
                                })}
                            </span>
                        ))}
                        {canEdit && (
                            <Button
                                type="button"
                                size="sm"
                                onClick={() =>
                                    onSetUpWithToken({
                                        templateId: readyTemplate?.id ?? null,
                                        serverName: server.name,
                                    })
                                }
                            >
                                <KeyRound aria-hidden="true" className="size-3.5!" />
                                {readyTemplate === null
                                    ? t('workerMcp.signIn.setUp')
                                    : t('workerMcp.signIn.setUpWith', {
                                          template: readyTemplate.name,
                                      })}
                            </Button>
                        )}
                    </AlertDescription>
                </Alert>
            )}
            <AlertDialog open={confirming} onOpenChange={setConfirming}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('workerMcp.confirmTitle', { name: server.name })}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {t('workerMcp.confirmText', {
                                name: server.name,
                                on: workerMcpHostsText(server.hosts) || t('workerMcp.noWorker'),
                            })}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    {overall !== 'connected' && (
                        <Alert variant="warn">
                            <AlertDescription>
                                {t(`workerMcp.confirmNotConnected.${overall}`, {
                                    name: server.name,
                                })}
                            </AlertDescription>
                        </Alert>
                    )}
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                        <AlertDialogAction
                            loading={setEnabled.isPending}
                            onClick={(event) => {
                                event.preventDefault();
                                setEnabled.mutate(true);
                            }}
                        >
                            {overall === 'connected'
                                ? t('workerMcp.enable')
                                : t('workerMcp.enableAnyway')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

/** One worker that has the server: its own status, when it was checked, and its own tools. */
function HostRow({
    host,
    readOnlyTools,
}: {
    readonly host: WorkerMcpHost;
    readonly readOnlyTools: readonly string[];
}) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    const status = host.checking && host.status === 'unchecked' ? 'checking' : host.status;
    return (
        <div className="flex flex-col gap-1.5 px-3 py-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="min-w-0 flex-1 text-small">
                    <span className="font-semibold">{host.workerName}</span>{' '}
                    <span className="text-muted-foreground">({host.scope})</span>
                </span>
                <McpStatusChip
                    status={status}
                    toolCount={host.toolCount}
                    reason={host.statusReason}
                />
                {host.checking && host.status !== 'unchecked' && (
                    <McpStatusChip status="checking" />
                )}
                <span className="text-caption text-muted-foreground">
                    {host.checkedAt === null
                        ? t('workerMcp.neverChecked')
                        : t('workerMcp.checked', {
                              when: memoryTimeAgo(host.checkedAt, i18n.language),
                          })}
                </span>
            </div>
            {/* A long reason is cut in the chip: the whole of it goes below. */}
            {host.status === 'failed' &&
                host.statusReason !== null &&
                host.statusReason.length > 40 && (
                    <p className="text-small text-err-text">{host.statusReason}</p>
                )}
            {host.status === 'connected' && host.tools !== null && host.tools.length > 0 && (
                <details className="text-small">
                    <summary className="cursor-pointer text-text-2">
                        {t('workerMcp.toolsOn', {
                            count: host.tools.length,
                            worker: host.workerName,
                        })}
                    </summary>
                    <ul className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                        {host.tools.map((tool) => (
                            <li key={tool.name} className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-mono-sm">{tool.name}</span>
                                <ToolRiskChip risk={toolRiskOf(tool, readOnlyTools)} />
                            </li>
                        ))}
                    </ul>
                </details>
            )}
        </div>
    );
}
