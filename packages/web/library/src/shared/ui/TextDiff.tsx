import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../i18n/library-messages';
import { lineDiff } from '../lib/line-diff';

export interface TextDiffProps {
    readonly before: string;
    readonly after: string;
    /** Extra classes for a multi-line diff's box, e.g. its height. */
    readonly className?: string;
}

/**
 * What changed between two texts: a one-line value as old → new, anything longer as a line
 * diff, removed lines on `err`, added ones on `ok`, each also said in words for screen readers.
 */
export function TextDiff({ before, after, className = 'max-h-72' }: TextDiffProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const oneLine = !before.includes('\n') && !after.includes('\n');
    if (oneLine) {
        return (
            <p className="flex flex-wrap items-center gap-1.5 font-mono text-mono-sm">
                <del className="rounded-[4px] bg-err-bg px-1 text-err-text">
                    {before || t('versions.empty')}
                </del>
                <span aria-hidden="true">→</span>
                <span className="sr-only">{t('versions.becomes')}</span>
                <ins className="rounded-[4px] bg-ok-bg px-1 text-ok-text no-underline">
                    {after || t('versions.empty')}
                </ins>
            </p>
        );
    }
    return (
        <pre
            className={`overflow-auto rounded-box border border-line bg-surface py-1.5 font-mono text-mono-sm ${className}`}
        >
            {lineDiff(before, after).map((line, index) => (
                <div
                    key={index}
                    className={`px-2 whitespace-pre-wrap ${
                        line.kind === 'removed'
                            ? 'bg-err-bg text-err-text'
                            : line.kind === 'added'
                              ? 'bg-ok-bg text-ok-text'
                              : 'text-text-2'
                    }`}
                >
                    <span aria-hidden="true" className="me-2 select-none">
                        {line.kind === 'removed' ? '−' : line.kind === 'added' ? '+' : ' '}
                    </span>
                    <span className="sr-only">
                        {line.kind === 'same' ? '' : t(`versions.line.${line.kind}`)}
                    </span>
                    {line.text || ' '}
                </div>
            ))}
        </pre>
    );
}
