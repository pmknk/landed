import type { TicketType } from '@landed/contracts';
import { ticketTypeTone } from '@landed/web-projects';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';

export interface TicketTagsProps {
    /** The ticket's type, if it has one. */
    readonly type: string | null;
    readonly labels: readonly string[];
    /** The project's ticket types, for the type's colour. */
    readonly types: readonly TicketType[];
}

/** A ticket's type, in its project's colour for it, then its labels. */
export function TicketTags({ type, labels, types }: TicketTagsProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    if (type === null && labels.length === 0) return null;
    return (
        <span className="inline-flex flex-wrap items-center gap-1">
            {type !== null && (
                <span
                    className={`inline-flex h-5 items-center rounded-[6px] border px-1.5 text-[0.75rem] font-semibold ${ticketTypeTone(types, type)}`}
                >
                    <span className="sr-only">{t('tags.type')} </span>
                    {type}
                </span>
            )}
            {labels.map((label) => (
                <span
                    key={label}
                    className="inline-flex h-5 items-center rounded-full border border-line bg-surface px-2 text-[0.75rem] text-text-2"
                >
                    <span className="sr-only">{t('tags.label')} </span>
                    {label}
                </span>
            ))}
        </span>
    );
}
