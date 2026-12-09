import { CopyButton } from '@landed/design-system';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { WORKERS_NAMESPACE } from '../i18n/workers-messages';

export interface CopyableCodeProps {
    /** What the code is ("Token", "Command"), shown above it. */
    readonly label: string;
    readonly code: string;
    /** The Copy button's name, saying what it copies ("Copy token"). */
    readonly copyLabel: string;
}

/**
 * One line of code to copy, as the add-worker dialog draws it: its label, then the code in mono
 * on the code ground, wrapping anywhere, with a Copy button at its end.
 */
export function CopyableCode({ label, code, copyLabel }: CopyableCodeProps) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const labelId = useId();
    return (
        <div role="group" aria-labelledby={labelId} className="flex flex-col gap-1.5">
            <span id={labelId} className="text-small font-medium text-muted-foreground">
                {label}
            </span>
            <div className="flex items-center gap-2 rounded-[10px] border border-line bg-code-bg py-1.5 pr-1.5 pl-3">
                <code className="min-w-0 flex-1 font-mono text-mono-sm break-all text-code-text">
                    {code}
                </code>
                <CopyButton
                    text={code}
                    className="min-h-7 shrink-0 border-line-2 bg-raised text-foreground hover:border-line-3 hover:bg-muted-bg"
                    label={copyLabel}
                    copiedLabel={t('copied')}
                    failedLabel={t('copyFailed')}
                />
            </div>
        </div>
    );
}
