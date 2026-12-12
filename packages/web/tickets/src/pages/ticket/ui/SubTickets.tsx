import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { Pipeline, Project, TicketDetail } from '@landed/contracts';
import {
    Button,
    Table,
    TableBody,
    TableCaption,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    TableRowLink,
} from '@landed/design-system';
import { PipelineIcon, pipelineQueries } from '@landed/web-pipeline';
import { useApiClient } from '@landed/web-shell';
import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TicketStatusBadge } from '../../../entities/ticket';
import { NewTicketDialog } from '../../../features/create-ticket';
import { ticketPagePath } from '../../../shared/config/ticket-paths';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';

export interface SubTicketsProps {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    readonly project: Project | undefined;
}

/**
 * The ticket's sub-tickets: "N of M done", "Add sub-ticket" (New ticket with this ticket as
 * the parent) and a table of them with their pipeline, repositories and status. Each runs its
 * own pipeline on its own branch.
 */
export function SubTickets({ workspaceId, ticket, project }: SubTicketsProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const api = useApiClient();
    const [adding, setAdding] = useState(false);
    const list = useQuery(pipelineQueries.list(api, workspaceId, ticket.projectId));
    const byId = new Map<string, Pipeline>(
        (list.data?.pipelines ?? []).map((pipeline) => [pipeline.id, pipeline]),
    );
    const subs = ticket.subTickets;
    return (
        <section aria-labelledby="ticket-sub-tickets" className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-3">
                <h2 id="ticket-sub-tickets" className="text-h3">
                    {t('subTickets.heading')}
                </h2>
                {subs.length > 0 && (
                    <span className="text-small text-muted-foreground">
                        {t('subTickets.progress', {
                            done: ticket.subTicketsDone,
                            count: ticket.subTicketCount,
                        })}
                    </span>
                )}
                <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="ms-auto"
                    disabled={!project}
                    onClick={() => setAdding(true)}
                >
                    <Plus aria-hidden="true" />
                    {t('subTickets.add')}
                </Button>
            </div>
            {subs.length === 0 ? (
                <p className="text-small text-muted-foreground">{t('subTickets.empty')}</p>
            ) : (
                <Table>
                    <TableCaption hidden>
                        {t('subTickets.caption', { key: ticket.key })}
                    </TableCaption>
                    <TableHeader>
                        <TableRow>
                            <TableHead className="w-[42%]">{t('subTickets.ticket')}</TableHead>
                            <TableHead>{t('subTickets.pipeline')}</TableHead>
                            <TableHead>{t('subTickets.repositories')}</TableHead>
                            <TableHead>{t('subTickets.status')}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {subs.map((sub) => {
                            const pipeline =
                                sub.pipelineId === null ? undefined : byId.get(sub.pipelineId);
                            return (
                                <TableRow key={sub.id}>
                                    <TableCell>
                                        <span className="flex min-w-0 items-baseline gap-3">
                                            <span
                                                aria-hidden="true"
                                                className="shrink-0 font-mono text-mono-sm text-muted-foreground"
                                            >
                                                {sub.key}
                                            </span>
                                            <span className="flex min-w-0 flex-col">
                                                <TableRowLink asChild>
                                                    <Link
                                                        to={ticketPagePath(
                                                            sub.projectId,
                                                            sub.number,
                                                        )}
                                                    >
                                                        <span className="sr-only">{sub.key} </span>
                                                        {sub.title}
                                                    </Link>
                                                </TableRowLink>
                                                <span className="text-small text-muted-foreground">
                                                    {sub.createdByNodeTitle !== null
                                                        ? t('subTickets.createdBy', {
                                                              block: sub.createdByNodeTitle,
                                                          })
                                                        : t('subTickets.createdByPerson')}
                                                </span>
                                            </span>
                                        </span>
                                    </TableCell>
                                    <TableCell label={t('subTickets.pipeline')}>
                                        {sub.pipelineName !== null ? (
                                            <span className="inline-flex items-center gap-2">
                                                <PipelineIcon
                                                    pipeline={{
                                                        name: sub.pipelineName,
                                                        color: pipeline?.color ?? 'gray',
                                                    }}
                                                    size="sm"
                                                />
                                                {sub.pipelineName}
                                            </span>
                                        ) : (
                                            <span className="text-muted-foreground">—</span>
                                        )}
                                    </TableCell>
                                    <TableCell label={t('subTickets.repositories')}>
                                        <span className="font-mono text-mono-sm text-text-2">
                                            {sub.repos.length > 0
                                                ? sub.repos.join(', ')
                                                : t('subTickets.noRepos')}
                                        </span>
                                    </TableCell>
                                    <TableCell label={t('subTickets.status')}>
                                        <TicketStatusBadge
                                            status={sub.status}
                                            waitingOn={sub.waitingOn}
                                        />
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
            )}
            {project && (
                <NewTicketDialog
                    workspaceId={workspaceId}
                    project={project}
                    open={adding}
                    onOpenChange={setAdding}
                    onCreated={() => undefined}
                    parent={{ number: ticket.number, key: ticket.key, title: ticket.title }}
                />
            )}
        </section>
    );
}
