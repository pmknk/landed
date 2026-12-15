import { useQuery } from '@tanstack/react-query';
import { mcpNeedsOf } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { useTranslation } from 'react-i18next';
import { mcpServerQueries } from '../../../entities/mcp-server';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { RailCard } from '../../../shared/ui/RailCard';

export interface McpNeedsCardProps {
    readonly workspaceId: string;
    /** The agent file's text. */
    readonly text: string;
    /** A machine's agent: its worker, whose Claude Code must have the servers; null otherwise. */
    readonly workerId: string | null;
}

/**
 * The MCP servers an agent file says it needs (`mcp_servers:` or `mcp__<server>…` tools), and
 * for a machine's agent whether its worker's Claude Code has each: a step attaches them from
 * there, and logs the ones it does not have. Nothing when the file names none.
 */
export function McpNeedsCard({ workspaceId, text, workerId }: McpNeedsCardProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const needs = mcpNeedsOf(text);
    const servers = useQuery({
        ...mcpServerQueries.list(api, workspaceId),
        enabled: needs.length > 0,
    });
    if (needs.length === 0) return null;
    const hostOf = (name: string) =>
        servers.data?.workerServers
            .find((one) => one.name === name)
            ?.hosts.find((host) => host.workerId === workerId);
    return (
        <RailCard title={t('liveFile.mcpNeeds.title')}>
            <ul className="grid gap-1 text-small">
                {needs.map(({ server, tools }) => {
                    const host = workerId === null ? undefined : hostOf(server);
                    return (
                        <li key={server} className="flex flex-wrap items-baseline gap-x-2">
                            <span className="font-mono">{server}</span>
                            {tools !== null && (
                                <span className="text-muted-foreground">
                                    {t('liveFile.mcpNeeds.only', { tools: tools.join(', ') })}
                                </span>
                            )}
                            {workerId !== null && servers.data !== undefined && (
                                <span className={host ? 'text-ok-text' : 'text-warn-text'}>
                                    {host
                                        ? t('liveFile.mcpNeeds.onWorker', {
                                              worker: host.workerName,
                                          })
                                        : t('liveFile.mcpNeeds.missing')}
                                </span>
                            )}
                        </li>
                    );
                })}
            </ul>
            <p className="mt-2 text-[0.75rem] text-muted-foreground">
                {t('liveFile.mcpNeeds.note')}
            </p>
        </RailCard>
    );
}
