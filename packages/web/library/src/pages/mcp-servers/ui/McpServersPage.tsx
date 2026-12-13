import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { mcpTemplateOf, type Agent, type McpServerItem } from '@landed/contracts';
import { Badge, Button } from '@landed/design-system';
import { LoadFailed, useApiClient, useDocumentTitle } from '@landed/web-shell';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import {
    McpServerIcon,
    McpTemplateIcon,
    mcpServerQueries,
    readOnlyToolNames,
} from '../../../entities/mcp-server';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
import { NewMcpServerDialog } from './NewMcpServerDialog';
import { WorkerMcpServersSection } from './WorkerMcpServersSection';

const CARD =
    'relative flex w-full flex-col gap-3 rounded-panel border border-line bg-background p-4 shadow-[0_1px_2px_var(--line)] transition-[border-color,box-shadow] duration-150 hover:border-line-3 has-focus-visible:shadow-focus';
const COVER_LINK =
    "text-foreground no-underline outline-none after:absolute after:inset-0 after:rounded-panel after:content-[''] hover:underline";

export interface McpServersPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
}

/**
 * `/mcp-servers`: the workspace's MCP servers — whole servers agents may use (all their tools,
 * or some) — as cards: name, how it is reached, its tools (read-only ones counted) and the
 * agents that attach it. "New MCP server" (Owner or Admin) opens the template gallery
 * (Jira, Linear, GitHub…) or a custom server's short form.
 */
export function McpServersPage({ workspaceId }: McpServersPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const navigate = useNavigate();
    const canEdit = useCanEditLibrary();
    const [creating, setCreating] = useState(false);
    useDocumentTitle(t('mcpServers.title'));
    const servers = useQuery(mcpServerQueries.list(api, workspaceId));
    const agents = useQuery(agentQueries.list(api, workspaceId));

    return (
        <div className="flex flex-col gap-6">
            <header className="flex flex-wrap items-end gap-4">
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <h1 className="text-h1">{t('mcpServers.heading')}</h1>
                    <p className="max-w-[46rem] text-muted-foreground">{t('mcpServers.intro')}</p>
                </div>
                {canEdit && (
                    <Button type="button" onClick={() => setCreating(true)}>
                        <Plus aria-hidden="true" className="size-4!" />
                        {t('mcpServers.new')}
                    </Button>
                )}
            </header>
            {servers.isError || agents.isError ? (
                <LoadFailed
                    onRetry={() => {
                        void servers.refetch();
                        void agents.refetch();
                    }}
                />
            ) : servers.data === undefined || agents.data === undefined ? (
                <div aria-busy="true" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    <span aria-hidden="true" className="m-skel h-36 rounded-panel" />
                    <span aria-hidden="true" className="m-skel h-36 rounded-panel" />
                </div>
            ) : servers.data.servers.length === 0 ? (
                <div className="flex flex-col items-start gap-2 rounded-panel border border-dashed border-line-3 p-6">
                    <h2 className="text-h3">{t('mcpServers.empty.heading')}</h2>
                    <p className="max-w-[40rem] text-muted-foreground">
                        {t('mcpServers.empty.text')}
                    </p>
                </div>
            ) : (
                <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {servers.data.servers.map((server) => (
                        <li key={server.id} className="flex">
                            <ServerCard server={server} agents={agents.data.agents} />
                        </li>
                    ))}
                </ul>
            )}
            {servers.data !== undefined && agents.data !== undefined && (
                <WorkerMcpServersSection
                    workspaceId={workspaceId}
                    servers={servers.data.workerServers}
                    agents={agents.data.agents}
                    canEdit={canEdit}
                />
            )}
            <NewMcpServerDialog
                workspaceId={workspaceId}
                open={creating}
                onOpenChange={setCreating}
                onOpenServer={(server) =>
                    void navigate({ to: '/mcp-servers/$serverId', params: { serverId: server.id } })
                }
            />
        </div>
    );
}

function ServerCard({
    server,
    agents,
}: {
    readonly server: McpServerItem;
    readonly agents: readonly Agent[];
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const usedBy = agents.filter((agent) =>
        agent.mcpServers.some(({ serverId }) => serverId === server.id),
    );
    const reach =
        server.transport === 'stdio' ? [server.command, ...server.args].join(' ') : server.url;
    const readOnly = readOnlyToolNames(server).length;
    const template = mcpTemplateOf(server.templateId);
    return (
        <article className={CARD}>
            <div className="flex items-center gap-3">
                {template ? (
                    <McpTemplateIcon icon={template.icon} category={template.category} size="sm" />
                ) : (
                    <McpServerIcon />
                )}
                <h2 className="min-w-0 flex-1 font-mono text-body font-semibold [overflow-wrap:anywhere]">
                    <Link
                        to="/mcp-servers/$serverId"
                        params={{ serverId: server.id }}
                        className={COVER_LINK}
                    >
                        {server.name}
                    </Link>
                </h2>
                <Badge>{t(`mcp.transports.${server.transport}`)}</Badge>
            </div>
            {template && (
                <p className="text-caption text-muted-foreground">
                    {t('mcpTemplates.fromTemplate', { name: template.name })}
                </p>
            )}
            {server.description !== '' && (
                <p className="line-clamp-2 text-small text-text-2">{server.description}</p>
            )}
            <code className="truncate font-mono text-mono-sm text-muted-foreground">{reach}</code>
            <div className="flex flex-wrap items-center gap-2 text-small">
                {server.tools === null ? (
                    <Badge variant={server.toolsError === null ? 'neutral' : 'err'}>
                        {server.toolsError === null
                            ? t('mcpServers.notTested')
                            : t('mcpServers.testFailed')}
                    </Badge>
                ) : (
                    <>
                        <Badge variant="info">
                            {t('mcpServer.toolCount', { count: server.tools.length })}
                        </Badge>
                        <Badge variant="ok">
                            {t('mcpServers.readOnlyCount', { count: readOnly })}
                        </Badge>
                        {server.toolsError !== null && (
                            <Badge variant="err">{t('mcpServers.testFailed')}</Badge>
                        )}
                    </>
                )}
            </div>
            <p className="text-small text-muted-foreground">
                {usedBy.length === 0
                    ? t('mcpServer.usedByEmpty')
                    : t('mcpServers.usedBy', {
                          count: usedBy.length,
                          names: usedBy.map(({ name }) => name).join(', '),
                      })}
            </p>
        </article>
    );
}
