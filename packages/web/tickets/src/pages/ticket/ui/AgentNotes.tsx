import type { AgentNoteSection, TicketDetail } from '@landed/contracts';
import { TranslatedMarkdown } from '@landed/web-shell';
import { ChevronRight, NotebookPen } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { relativeTime } from '../../../shared/lib/time';
import { useNow } from '../../../shared/lib/useNow';

export interface AgentNotesProps {
    readonly ticket: TicketDetail;
    /** Opens the Run tab at a run of a block. */
    readonly onOpenStep: (runId: string) => void;
}

/**
 * The ticket's "Agent notes": what its agents wrote for people with `update_ticket` (a triage,
 * a summary), one collapsible section each, open by default, in rendered Markdown, with who
 * wrote it last, when, and a link to that step on the Run tab. Nothing when there are none.
 */
export function AgentNotes({ ticket, onOpenStep }: AgentNotesProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const headingId = useId();
    if (ticket.agentNotes.length === 0) return null;
    return (
        <section
            aria-labelledby={headingId}
            className="flex flex-col gap-3 rounded-card border border-line px-4.5 py-4"
        >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id={headingId} className="flex items-center gap-2 text-h3">
                    <NotebookPen aria-hidden="true" className="size-4 text-link" />
                    {t('agentNotes.heading')}
                </h2>
                <p className="text-small text-muted-foreground">{t('agentNotes.about')}</p>
            </div>
            <ul className="flex flex-col divide-y divide-line">
                {ticket.agentNotes.map((section) => (
                    <li key={section.title} className="py-1">
                        <NoteSection ticket={ticket} section={section} onOpenStep={onOpenStep} />
                    </li>
                ))}
            </ul>
        </section>
    );
}

function NoteSection({
    ticket,
    section,
    onOpenStep,
}: {
    readonly ticket: TicketDetail;
    readonly section: AgentNoteSection;
    readonly onOpenStep: (runId: string) => void;
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const now = useNow();
    const run = ticket.runs.find(({ id }) => id === section.runId);
    const step = run === undefined ? section.blockTitle : `${run.title} #${run.attempt}`;
    return (
        <details open className="group">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-ctl py-2 font-medium [&::-webkit-details-marker]:hidden">
                <ChevronRight
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
                />
                <span className="min-w-0 [overflow-wrap:anywhere]">{section.title}</span>
            </summary>
            <div className="flex flex-col gap-2 pb-3 pl-6">
                <p className="flex flex-wrap items-center gap-x-1.5 text-small text-muted-foreground">
                    <span>
                        {t('agentNotes.by', {
                            agent: section.agentName,
                            version:
                                section.agentVersion === null ? '' : ` v${section.agentVersion}`,
                        })}
                    </span>
                    <span aria-hidden="true">·</span>
                    <time dateTime={section.updatedAt} title={section.updatedAt}>
                        {section.updatedAt === section.createdAt
                            ? relativeTime(section.updatedAt, now, i18n.language)
                            : t('agentNotes.updated', {
                                  when: relativeTime(section.updatedAt, now, i18n.language),
                              })}
                    </time>
                    <span aria-hidden="true">·</span>
                    {run === undefined ? (
                        <span>{t('agentNotes.duringStep', { step })}</span>
                    ) : (
                        <button
                            type="button"
                            className="text-link underline underline-offset-3"
                            onClick={() => onOpenStep(section.runId)}
                        >
                            {t('agentNotes.duringStep', { step })}
                        </button>
                    )}
                </p>
                <TranslatedMarkdown className="text-text-2">{section.body}</TranslatedMarkdown>
            </div>
        </details>
    );
}
