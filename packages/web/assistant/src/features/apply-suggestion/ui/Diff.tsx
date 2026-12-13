import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { foldDiff, lineDiff } from '../../../shared/lib/line-diff';

/** The item's text now against the suggested one, unchanged runs folded. */
export function Diff({ before, after }: { readonly before: string; readonly after: string }) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const lines = foldDiff(lineDiff(before, after));
    return (
        <div
            role="group"
            aria-label={t('suggestion.diff')}
            className="max-h-72 overflow-auto rounded-sm border border-line bg-background font-mono text-mono-sm"
        >
            {lines.map((line, index) =>
                line.kind === 'folded' ? (
                    <div key={index} className="px-2 py-0.5 text-muted-foreground italic">
                        {t('suggestion.folded', { count: line.count })}
                    </div>
                ) : (
                    <div
                        key={index}
                        className={
                            line.kind === 'added'
                                ? 'bg-ok-bg px-2 whitespace-pre-wrap text-ok-text [overflow-wrap:anywhere]'
                                : line.kind === 'removed'
                                  ? 'bg-err-bg px-2 whitespace-pre-wrap text-err-text line-through decoration-err-text/40 [overflow-wrap:anywhere]'
                                  : 'px-2 whitespace-pre-wrap text-text-2 [overflow-wrap:anywhere]'
                        }
                    >
                        <span aria-hidden="true" className="me-2 select-none">
                            {line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}
                        </span>
                        {line.kind !== 'same' && (
                            <span className="sr-only">
                                {t(
                                    line.kind === 'added'
                                        ? 'suggestion.added'
                                        : 'suggestion.removed',
                                )}
                            </span>
                        )}
                        {line.text === '' ? ' ' : line.text}
                    </div>
                ),
            )}
        </div>
    );
}
