import { Link } from '@tanstack/react-router';
import { isSubTicketSettled, type NodeRunRecord, type TicketDetail } from '@landed/contracts';
import { Spinner } from '@landed/design-system';
import { GitMerge } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TicketStatusBadge } from '../../../entities/ticket';
import { ticketPagePath } from '../../../shared/config/ticket-paths';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';

/**
 * A Wait on sub-tickets in the Run tab: the sub-tickets it waits for, live from the ticket's
 * own list (running, waiting, done…), each a link with the block it is at, and which were
 * merged or skipped; "Merging…" while the merge job is out.
 */
export function SubTicketsWait({
    ticket,
    run,
}: {
    readonly ticket: TicketDetail;
    readonly run: NodeRunRecord;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const wait = run.wait;
    if (wait === null || wait.mode !== 'subTickets') return null;
    const node = ticket.graph.nodes.find(({ id }) => id === run.nodeId);
    const from = node?.kind === 'wait' ? node.subTicketsFrom : null;
    const keys = new Set(wait.subTickets.map(({ key }) => key));
    const subs = ticket.subTickets.filter(
        (sub) =>
            keys.has(sub.key) ||
            (sub.status !== 'draft' && (from === null || sub.createdByNodeId === from)),
    );
    const done = subs.filter(({ status }) => status === 'done').length;
    const waiting = run.status === 'waiting';
    return (
        <section
            aria-labelledby={`sub-tickets-${run.id}`}
            className="flex flex-col gap-2 rounded-box border border-line bg-surface px-3 py-2.5"
        >
            <h3
                id={`sub-tickets-${run.id}`}
                className="flex items-baseline gap-2 text-small font-semibold"
            >
                {t('runTab.subTickets.heading')}
                <span className="font-normal text-muted-foreground">
                    {t('runTab.subTickets.progress', { done, count: subs.length })}
                </span>
            </h3>
            {subs.length === 0 ? (
                <p className="text-small text-muted-foreground">{t('runTab.subTickets.none')}</p>
            ) : (
                <ul className="flex flex-col divide-y divide-line">
                    {subs.map((sub) => (
                        <li
                            key={sub.id}
                            className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-small"
                        >
                            {!isSubTicketSettled(sub.status) && (
                                <Spinner className="size-3 text-link" aria-hidden="true" />
                            )}
                            <Link
                                to={ticketPagePath(sub.projectId, sub.number)}
                                className="font-mono text-mono-sm text-link hover:underline"
                            >
                                {sub.key}
                            </Link>
                            <span className="min-w-0 flex-1 truncate">{sub.title}</span>
                            {sub.currentNodeTitle !== null && !isSubTicketSettled(sub.status) && (
                                <span className="text-muted-foreground">
                                    {sub.currentNodeTitle}
                                </span>
                            )}
                            {wait.merged.includes(sub.key) && (
                                <span className="inline-flex items-center gap-1 text-ok-text">
                                    <GitMerge aria-hidden="true" className="size-3" />
                                    {t('runTab.subTickets.merged')}
                                </span>
                            )}
                            {wait.skipped.includes(sub.key) && (
                                <span className="text-muted-foreground">
                                    {t('runTab.subTickets.skipped')}
                                </span>
                            )}
                            <TicketStatusBadge status={sub.status} waitingOn={sub.waitingOn} />
                        </li>
                    ))}
                </ul>
            )}
            {waiting && wait.pollOut && (
                <p className="flex items-center gap-2 text-small text-link">
                    <GitMerge aria-hidden="true" className="size-3.5" />
                    {t('runTab.subTickets.merging', { branch: ticket.branch })}
                </p>
            )}
        </section>
    );
}
