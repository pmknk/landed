import { useQuery } from '@tanstack/react-query';
import {
    claudeCommandLines,
    mcpServersAccessOf,
    type AgentCommandSettings,
    type AgentMcpServer,
} from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { Fragment } from 'react';
import { attachableServersOf, mcpServerQueries } from '../../../entities/mcp-server';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { RailCard } from '../../../shared/ui/RailCard';

/**
 * "How the worker runs it": the `claude -p` command line the agent's settings make, with its
 * block tools served over MCP, read-only and kept in step with the editor as the person types.
 */
export function AgentCommandPreview({
    workspaceId,
    settings,
    toolNames,
    mcpServers = [],
}: {
    readonly workspaceId: string;
    readonly settings: AgentCommandSettings;
    /** The agent's block tools, `mcp__landed__<name>`. */
    readonly toolNames: readonly string[];
    /** The library MCP servers it attaches, with their filters. */
    readonly mcpServers?: readonly AgentMcpServer[];
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const servers = useQuery({
        ...mcpServerQueries.list(api, workspaceId),
        enabled: mcpServers.length > 0,
    });
    const access = mcpServersAccessOf(
        mcpServers.flatMap((attached) => {
            const server = attachableServersOf(servers.data).find(
                ({ id }) => id === attached.serverId,
            );
            return server === undefined
                ? []
                : [
                      {
                          server,
                          filter: attached,
                          knownTools: server.tools?.map(({ name }) => name) ?? null,
                      },
                  ];
        }),
    );
    const lines = claudeCommandLines(
        settings,
        t('agent.stepTask'),
        [...toolNames, ...access.allowed],
        access.denied,
    );
    return (
        <RailCard title={t('agent.howItRuns')}>
            <p className="text-small text-muted-foreground">{t('agent.howItRunsText')}</p>
            <pre
                aria-label={t('agent.commandLabel')}
                // Scrollable, so it is reachable by keyboard.
                tabIndex={0}
                className="overflow-x-auto rounded-ctl bg-code-bg px-3 py-2.5 font-mono text-[0.6875rem] leading-[1.15rem] whitespace-pre-wrap text-code-text focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
            >
                <code>
                    {lines.map((line, index) => (
                        <Fragment key={index}>
                            {index > 0 && '\n'}
                            {/* A long tool list may wrap after any comma; copying keeps one line. */}
                            {line.split(',').map((part, at) => (
                                <Fragment key={at}>
                                    {at > 0 && (
                                        <>
                                            ,<wbr />
                                        </>
                                    )}
                                    {part}
                                </Fragment>
                            ))}
                        </Fragment>
                    ))}
                </code>
            </pre>
        </RailCard>
    );
}
