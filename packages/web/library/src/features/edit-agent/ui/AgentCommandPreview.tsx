import { claudeCommandLines, type AgentCommandSettings } from '@landed/contracts';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { RailCard } from '../../../shared/ui/RailCard';

/**
 * "How the worker runs it": the `claude -p` command line the agent's settings make, with its
 * block tools served over MCP, read-only and kept in step with the editor as the person types.
 */
export function AgentCommandPreview({
    settings,
    toolNames,
}: {
    readonly settings: AgentCommandSettings;
    /** The agent's block tools, `mcp__landed__<name>`. */
    readonly toolNames: readonly string[];
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const lines = claudeCommandLines(settings, t('agent.stepTask'), toolNames);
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
