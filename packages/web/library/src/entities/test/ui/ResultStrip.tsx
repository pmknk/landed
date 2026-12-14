import type { TestResultBrief } from '@landed/contracts';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { RESULT_DOT } from './TestResultBadge';

export interface ResultStripProps {
    /** Newest first. */
    readonly results: readonly TestResultBrief[];
}

/**
 * The last runs of a test as a strip of small bars, oldest to newest; each bar's title says
 * the status, environment and ticket, and the whole strip is one sentence for screen readers.
 */
export function ResultStrip({ results }: ResultStripProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    if (results.length === 0) {
        return <span className="text-small text-muted-foreground">{t('tests.noRuns')}</span>;
    }
    const oldestFirst = [...results].reverse();
    const passed = results.filter(({ status }) => status === 'passed').length;
    return (
        <span className="inline-flex items-center gap-[3px]">
            <span className="sr-only">
                {t('tests.stripLabel', { count: results.length, passed })}
            </span>
            {oldestFirst.map((result) => (
                <span
                    key={result.id}
                    aria-hidden="true"
                    title={`${t(`tests.status.${result.status}`)} · ${result.environment}${result.ticketKey ? ` · ${result.ticketKey}` : ''}`}
                    className={`h-3.5 w-1.5 rounded-[2px] ${RESULT_DOT[result.status]}`}
                />
            ))}
        </span>
    );
}
