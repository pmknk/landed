import type { TestResult } from '@landed/contracts';
import { Badge } from '@landed/design-system';
import { Bot, FileCode2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { relativeTime } from '../../../shared/lib/relative-time';
import { EvidenceList } from './EvidenceList';
import { TestResultBadge } from './TestResultBadge';

export interface TestResultCardProps {
    readonly workspaceId: string;
    readonly result: TestResult;
    /** Whether the test's id and title head the card (a ticket's list); a test's page omits them. */
    readonly showTest?: boolean;
    /** When the card is drawn, for "3 min ago". */
    readonly now: number;
    /** A link to the test, when it can be opened. */
    readonly testLink?: ReactNode;
}

/**
 * One result: its status, how it ran (script or agent), the environment, why it was picked,
 * the verdict of a failure, duration and cost, then its evidence.
 */
export function TestResultCard({
    workspaceId,
    result,
    showTest = false,
    now,
    testLink,
}: TestResultCardProps) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    const failed = result.status === 'failed';
    return (
        <article
            className={`flex flex-col gap-2.5 rounded-box border px-4 py-3 ${failed ? 'border-err/40 bg-err-bg/30' : 'border-line bg-background'}`}
        >
            <header className="flex flex-wrap items-center gap-2">
                <TestResultBadge status={result.status} />
                {showTest && (
                    <span className="flex min-w-0 items-baseline gap-2">
                        {testLink ?? (
                            <span className="font-mono text-mono-sm font-semibold">
                                {result.testKey}
                            </span>
                        )}
                        <span className="truncate text-body">{result.title}</span>
                    </span>
                )}
                <span className="ms-auto flex flex-wrap items-center gap-1.5 text-small text-muted-foreground">
                    <Badge
                        variant="neutral"
                        icon={result.mode === 'script' ? <FileCode2 /> : <Bot />}
                    >
                        {t(`tests.mode.${result.mode}`)}
                    </Badge>
                    {!showTest && <Badge variant="info">{result.environment}</Badge>}
                    {result.durationMs !== null && (
                        <span>
                            {t('tests.duration', { seconds: Math.round(result.durationMs / 1000) })}
                        </span>
                    )}
                    {result.costUsd !== null && <span>${result.costUsd.toFixed(2)}</span>}
                    <span>{relativeTime(result.createdAt, now, i18n.language)}</span>
                </span>
            </header>
            {(result.reason !== '' || result.verdict !== null) && (
                <p className="flex flex-wrap items-center gap-2 text-small text-text-2">
                    {result.verdict !== null && (
                        <Badge variant={result.verdict === 'real_bug' ? 'err' : 'warn'}>
                            {t(`tests.verdict.${result.verdict}`)}
                        </Badge>
                    )}
                    {result.reason !== '' && (
                        <span>
                            <span className="text-muted-foreground">{t('tests.selected')} </span>
                            {result.reason}
                        </span>
                    )}
                </p>
            )}
            <EvidenceList workspaceId={workspaceId} evidence={result.evidence} />
            {(result.stepTitle !== null ||
                result.ticketKey !== null ||
                result.workerName !== null) && (
                <p className="text-caption text-muted-foreground">
                    {[result.ticketKey, result.stepTitle, result.workerName]
                        .filter(Boolean)
                        .join(' · ')}
                </p>
            )}
        </article>
    );
}
