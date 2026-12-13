import type { AgentMcpServer } from '@landed/contracts';
import { PlugZap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { allowedToolCount } from '../lib/tool-risk';
import type { AttachableMcpServer } from '../model/attachable';

export interface McpServerChipsProps {
    /** The servers an agent attaches, with their filters. */
    readonly attached: readonly AgentMcpServer[];
    /** The workspace's servers; a server not among them is left out. */
    readonly servers: readonly AttachableMcpServer[];
    /** A label for the list, read by screen readers. */
    readonly label?: string;
    readonly size?: 'sm' | 'xs';
}

/**
 * An agent's MCP servers as chips: "jira · 12 tools", "linear · all tools" (all tools of a
 * server never tested); a server from workers is marked "worker". Nothing when it attaches none.
 */
export function McpServerChips({ attached, servers, label, size = 'sm' }: McpServerChipsProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const shown = attached.flatMap((one) => {
        const server = servers.find(({ id }) => id === one.serverId);
        return server === undefined ? [] : [{ one, server }];
    });
    if (shown.length === 0) return null;
    return (
        <ul aria-label={label ?? t('agentMcp.heading')} className="flex flex-wrap gap-1.5">
            {shown.map(({ one, server }) => {
                const count = allowedToolCount(one, server);
                return (
                    <li
                        key={server.id}
                        className={`inline-flex items-center gap-1.5 rounded-[6px] bg-info-bg text-info-text ${size === 'xs' ? 'px-1.5 py-px text-[0.6875rem]' : 'px-2 py-0.5 text-small'}`}
                    >
                        <PlugZap aria-hidden="true" className="size-3.5" strokeWidth={1.9} />
                        {server.worker !== undefined && (
                            <span className="rounded-[4px] bg-surface px-1 text-[0.625rem] font-semibold uppercase tracking-wide text-text-2">
                                {t('workerMcp.marker')}
                            </span>
                        )}
                        {t('agentMcp.chip', {
                            name: server.name,
                            tools:
                                one.mode === 'all' && count === null
                                    ? t('mcpServer.filterAll')
                                    : t('mcpServer.toolCount', {
                                          count: count ?? one.tools.length,
                                      }),
                        })}
                    </li>
                );
            })}
        </ul>
    );
}
