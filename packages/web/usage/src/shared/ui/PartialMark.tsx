import { useTranslation } from 'react-i18next';
import { USAGE_NAMESPACE } from '../i18n/usage-messages';

export interface PartialMarkProps {
    /** How many runs of the row were counted from their last progress report. */
    readonly runs: number;
}

/** A small "partial" beside an amount that includes runs recorded without their end. */
export function PartialMark({ runs }: PartialMarkProps) {
    const { t } = useTranslation(USAGE_NAMESPACE);
    if (runs === 0) return null;
    const label = t('cost.partialMarkLabel', { count: runs });
    return (
        <span
            title={label}
            className="ms-1.5 inline-block rounded-sm bg-warn-bg px-1 text-caption font-medium text-warn-text"
        >
            <span aria-hidden="true">{t('cost.partialMark')}</span>
            <span className="sr-only">{label}</span>
        </span>
    );
}
