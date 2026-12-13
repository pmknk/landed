import { useMutation, useQueryClient } from '@tanstack/react-query';
import { WorkerMcpServerItem, workerMcpHostsText, type Agent } from '@landed/contracts';
import {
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
import { RefreshCw, Server } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    MCP_SERVER_QUERY_ROOT,
    McpServerIcon,
    ToolRiskChip,
    mcpServersPath,
    readOnlyToolNames,
    toolRiskOf,
} from '../../../entities/mcp-server';
import { memoryTimeAgo } from '../../../entities/memory';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

export interface WorkerMcpServersSectionProps {
    readonly workspaceId: string;
    readonly servers: readonly WorkerMcpServerItem[];
    readonly agents: readonly Agent[];
    readonly canEdit: boolean;
}

/**
 * "From workers": the MCP servers Claude Code itself has on the workers' machines (`claude mcp
 * add`), as the workers report them — names, scopes and tools only; their commands, URLs and
 * keys stay on the machines. Off for agents until an Owner or an Admin enables one (a confirm
 * says it is code Landed does not know); "List tools" asks a worker to start it and list its
 * tools; "Refresh" asks every worker to read its config again.
 */
export function WorkerMcpServersSection({
    workspaceId,
    servers,
    agents,
    canEdit,
}: WorkerMcpServersSectionProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const queryClient = useQueryClient();
    const invalidate = () => queryClient.invalidateQueries({ queryKey: MCP_SERVER_QUERY_ROOT });
    const refresh = useMutation({
        mutationFn: () => api.post(`${mcpServersPath(workspaceId)}/from-workers/refresh`, {}),
        onSuccess: () => {
            // Workers ask every 20 s; look again shortly after.
            setTimeout(() => void invalidate(), 25_000);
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
}: {
    readonly workspaceId: string;
    readonly server: WorkerMcpServerItem;
    readonly usedBy: readonly Agent[];
    readonly canEdit: boolean;
    readonly onChanged: () => void;
}) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const [confirming, setConfirming] = useState(false);
    const path = `${mcpServersPath(workspaceId)}/from-workers/${encodeURIComponent(server.id)}`;
    const setEnabled = useMutation({
        mutationFn: (enabled: boolean) =>
            api.put(`${path}/enabled`, { enabled }, WorkerMcpServerItem),
        onSuccess: () => {
            setConfirming(false);
            onChanged();
        },
    });
    const listTools = useMutation({
        mutationFn: () => api.post(`${path}/list-tools`, {}),
        onSuccess: () => {
            onChanged();
            setTimeout(onChanged, 25_000);
        },
    });
    const gone = server.hosts.length === 0;
    const readOnly = server.tools === null ? 0 : readOnlyToolNames(server).length;
    return (
        <div className="flex flex-col gap-2 px-4 py-3">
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
                    {server.tools === null ? (
                        <Badge variant={server.toolsError === null ? 'neutral' : 'err'}>
                            {server.toolsPending
                                ? t('workerMcp.listing')
                                : server.toolsError === null
                                  ? t('workerMcp.toolsUnknown')
                                  : t('workerMcp.listFailed')}
                        </Badge>
                    ) : (
                        <>
                            <Badge variant="info">
                                {t('mcpServer.toolCount', { count: server.tools.length })}
                            </Badge>
                            <Badge variant="ok">
                                {t('mcpServers.readOnlyCount', { count: readOnly })}
                            </Badge>
                        </>
                    )}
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
                            loading={listTools.isPending}
                            onClick={() => listTools.mutate()}
                        >
                            {t('workerMcp.listTools')}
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
            {server.toolsError !== null && server.tools === null && (
                <p className="text-small text-err-text">{server.toolsError}</p>
            )}
            {server.tools !== null && server.tools.length > 0 && (
                <details className="text-small">
                    <summary className="cursor-pointer text-text-2">
                        {t('workerMcp.showTools')}
                    </summary>
                    <ul className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                        {server.tools.map((tool) => (
                            <li key={tool.name} className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-mono-sm">{tool.name}</span>
                                <ToolRiskChip risk={toolRiskOf(tool, server.readOnlyTools)} />
                            </li>
                        ))}
                    </ul>
                </details>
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
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                        <AlertDialogAction
                            loading={setEnabled.isPending}
                            onClick={(event) => {
                                event.preventDefault();
                                setEnabled.mutate(true);
                            }}
                        >
                            {t('workerMcp.enable')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
