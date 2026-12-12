import type { UsageAgentRow, UsageSummary } from '@landed/contracts';
import {
    Table,
    TableBody,
    TableCaption,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    TableRowLink,
} from '@landed/design-system';
import { ProjectTile } from '@landed/web-projects';
import { TicketStatusBadge } from '@landed/web-tickets';
import type { TFunction } from 'i18next';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { compact, count, modelLabel, money, percent } from '../../../shared/lib/format';
import { USAGE_NAMESPACE } from '../../../shared/i18n/usage-messages';
import { PartialMark } from '../../../shared/ui/PartialMark';

export interface UsageTablesProps {
    readonly summary: UsageSummary;
}

/** Tokens, or "—" (read as "Not recorded") when unknown: never shown as zero. */
function Tokens({ value }: { readonly value: number | null }) {
    const { t, i18n } = useTranslation(USAGE_NAMESPACE);
    if (value === null) {
        return (
            <>
                <span aria-hidden="true">{t('unknown')}</span>
                <span className="sr-only">{t('unknownTokens')}</span>
            </>
        );
    }
    return <>{compact(value, i18n.language)}</>;
}

/** A table's heading over its frame. */
function TableSection({
    heading,
    aside,
    children,
}: {
    readonly heading: string;
    readonly aside?: ReactNode;
    readonly children: (headingId: string) => ReactNode;
}) {
    const headingId = useId();
    return (
        <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-2.5">
            <div className="flex items-baseline gap-2.5">
                <h2 id={headingId} className="flex-1 text-h2">
                    {heading}
                </h2>
                {aside}
            </div>
            {children(headingId)}
        </section>
    );
}

/** What an agent row is called, and the line under: its model, or who and where from. */
function agentNames(t: TFunction, row: UsageAgentRow) {
    const model = modelLabel(row.model);
    switch (row.kind) {
        case 'ticketRun':
            return { name: row.agentName || t('model.unknown'), sub: model };
        case 'askAi':
            return {
                name: t('kind.askAi'),
                sub: [model, t('byAgent.people', { count: row.people })]
                    .filter(Boolean)
                    .join(' · '),
            };
        case 'testRun':
        case 'helpWrite':
            return { name: t(`kind.${row.kind}`), sub: t('byAgent.fromEditors') };
        default:
            return { name: t('kind.other'), sub: model };
    }
}

/**
 * The period's tables: spend by project (share bar, tokens, spent, a total row), by agent
 * (runs, average run, tokens, spent; Ask AI, test runs and Help me write as their own rows,
 * with what each person's Ask AI messages cost under a disclosure — never their content), and
 * the most expensive tickets (status, runs, tokens, spent), each linking to its ticket.
 */
export function UsageTables({ summary }: UsageTablesProps) {
    const { t, i18n } = useTranslation(USAGE_NAMESPACE);
    const locale = i18n.language;
    const total = summary.byProject.reduce((sum, row) => sum + row.spendUsd, 0);
    const totalTokens = summary.byProject.some((row) => row.tokens !== null)
        ? summary.byProject.reduce((sum, row) => sum + (row.tokens ?? 0), 0)
        : null;

    return (
        <div className="flex flex-col gap-6">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,26rem),1fr))] gap-4">
                <TableSection heading={t('byProject.heading')}>
                    {(headingId) => (
                        <Table aria-labelledby={headingId}>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-[34%]">
                                        {t('byProject.project')}
                                    </TableHead>
                                    <TableHead className="w-[30%]">
                                        {t('byProject.share')}
                                    </TableHead>
                                    <TableHead align="end">{t('byProject.tokens')}</TableHead>
                                    <TableHead align="end">{t('byProject.spent')}</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {summary.byProject.map((row) => {
                                    const share = total === 0 ? 0 : row.spendUsd / total;
                                    const name =
                                        row.projectId === null ? t('project.none') : row.name;
                                    return (
                                        <TableRow key={row.projectId ?? 'none'}>
                                            <TableHead className="font-medium">
                                                <span className="flex items-center gap-2">
                                                    {row.projectId === null || row.key === null ? (
                                                        <span
                                                            aria-hidden="true"
                                                            className="size-[18px] flex-none rounded-[5px] bg-muted-bg"
                                                        />
                                                    ) : (
                                                        <ProjectTile
                                                            project={{ name, key: row.key }}
                                                            size="sm"
                                                        />
                                                    )}
                                                    {name}
                                                </span>
                                            </TableHead>
                                            <TableCell label={t('byProject.share')}>
                                                <span className="flex w-full items-center gap-2">
                                                    <span
                                                        aria-hidden="true"
                                                        className="flex h-1.5 flex-1 rounded-[3px] bg-muted-bg"
                                                    >
                                                        <span
                                                            className="rounded-[3px] bg-primary"
                                                            style={{ width: `${share * 100}%` }}
                                                        />
                                                    </span>
                                                    <span className="w-9 text-small text-muted-foreground tabular-nums">
                                                        {percent(share, locale)}
                                                    </span>
                                                </span>
                                            </TableCell>
                                            <TableCell
                                                align="end"
                                                label={t('byProject.tokens')}
                                                className="tabular-nums"
                                            >
                                                <Tokens value={row.tokens} />
                                            </TableCell>
                                            <TableCell
                                                align="end"
                                                label={t('byProject.spent')}
                                                className="font-medium tabular-nums"
                                            >
                                                {money(row.spendUsd, locale)}
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                                <TableRow className="border-t border-line font-semibold">
                                    <TableHead>{t('byProject.all')}</TableHead>
                                    <TableCell />
                                    <TableCell
                                        align="end"
                                        label={t('byProject.tokens')}
                                        className="font-semibold tabular-nums"
                                    >
                                        <Tokens value={totalTokens} />
                                    </TableCell>
                                    <TableCell
                                        align="end"
                                        label={t('byProject.spent')}
                                        className="font-semibold tabular-nums"
                                    >
                                        {money(total, locale)}
                                    </TableCell>
                                </TableRow>
                            </TableBody>
                        </Table>
                    )}
                </TableSection>

                <TableSection heading={t('byAgent.heading')}>
                    {(headingId) => (
                        <>
                            <Table aria-labelledby={headingId}>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="w-[36%]">
                                            {t('byAgent.agent')}
                                        </TableHead>
                                        <TableHead align="end">{t('byAgent.runs')}</TableHead>
                                        <TableHead align="end">{t('byAgent.avg')}</TableHead>
                                        <TableHead align="end">{t('byAgent.tokens')}</TableHead>
                                        <TableHead align="end">{t('byAgent.spent')}</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {summary.byAgent.map((row) => {
                                        const { name, sub } = agentNames(t, row);
                                        return (
                                            <TableRow key={`${row.kind}:${row.agentName ?? ''}`}>
                                                <TableHead className="font-medium">
                                                    <span className="flex flex-col leading-[18px]">
                                                        {name}
                                                        {sub && (
                                                            <span className="text-small font-normal text-muted-foreground">
                                                                {sub}
                                                            </span>
                                                        )}
                                                    </span>
                                                </TableHead>
                                                <TableCell
                                                    align="end"
                                                    label={t('byAgent.runs')}
                                                    className="tabular-nums"
                                                >
                                                    {count(row.runs, locale)}
                                                </TableCell>
                                                <TableCell
                                                    align="end"
                                                    label={t('byAgent.avg')}
                                                    className="tabular-nums"
                                                >
                                                    {money(
                                                        row.runs === 0
                                                            ? 0
                                                            : row.spendUsd / row.runs,
                                                        locale,
                                                    )}
                                                </TableCell>
                                                <TableCell
                                                    align="end"
                                                    label={t('byAgent.tokens')}
                                                    className="tabular-nums"
                                                >
                                                    <Tokens value={row.tokens} />
                                                </TableCell>
                                                <TableCell
                                                    align="end"
                                                    label={t('byAgent.spent')}
                                                    className="font-medium tabular-nums"
                                                >
                                                    {money(row.spendUsd, locale)}
                                                    <PartialMark runs={row.partialRuns} />
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                            {summary.askAiByPerson.length > 0 && (
                                <details className="group rounded-box border border-line px-3 py-2">
                                    <summary className="flex cursor-pointer list-none items-center gap-1.5 text-body font-medium [&::-webkit-details-marker]:hidden">
                                        <ChevronRight
                                            aria-hidden="true"
                                            className="size-4 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none"
                                        />
                                        {t('byAgent.askAiByPerson')}
                                    </summary>
                                    <p className="mt-1.5 mb-2 text-small text-muted-foreground">
                                        {t('byAgent.askAiPrivate')}
                                    </p>
                                    <Table>
                                        <TableCaption hidden>
                                            {t('byAgent.askAiByPerson')}
                                        </TableCaption>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>{t('byAgent.person')}</TableHead>
                                                <TableHead align="end">
                                                    {t('byAgent.messages')}
                                                </TableHead>
                                                <TableHead align="end">
                                                    {t('byAgent.tokens')}
                                                </TableHead>
                                                <TableHead align="end">
                                                    {t('byAgent.spent')}
                                                </TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {summary.askAiByPerson.map((row) => (
                                                <TableRow key={row.personId}>
                                                    <TableHead className="font-medium">
                                                        {row.name || t('filters.someone')}
                                                    </TableHead>
                                                    <TableCell
                                                        align="end"
                                                        label={t('byAgent.messages')}
                                                        className="tabular-nums"
                                                    >
                                                        {count(row.runs, locale)}
                                                    </TableCell>
                                                    <TableCell
                                                        align="end"
                                                        label={t('byAgent.tokens')}
                                                        className="tabular-nums"
                                                    >
                                                        <Tokens value={row.tokens} />
                                                    </TableCell>
                                                    <TableCell
                                                        align="end"
                                                        label={t('byAgent.spent')}
                                                        className="font-medium tabular-nums"
                                                    >
                                                        {money(row.spendUsd, locale)}
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </details>
                            )}
                        </>
                    )}
                </TableSection>
            </div>

            <TableSection heading={t('tickets.heading')}>
                {(headingId) =>
                    summary.topTickets.length === 0 ? (
                        <p className="text-body text-muted-foreground">{t('tickets.none')}</p>
                    ) : (
                        <Table aria-labelledby={headingId}>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-[38%]">{t('tickets.ticket')}</TableHead>
                                    <TableHead>{t('tickets.project')}</TableHead>
                                    <TableHead>{t('tickets.status')}</TableHead>
                                    <TableHead align="end">{t('tickets.runs')}</TableHead>
                                    <TableHead align="end">{t('tickets.tokens')}</TableHead>
                                    <TableHead align="end">{t('tickets.spent')}</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {summary.topTickets.map((row) => (
                                    <TableRow key={row.ticketId}>
                                        <TableHead className="font-normal">
                                            <TableRowLink asChild>
                                                <Link
                                                    to="/projects/$projectId/tickets/$ticketNumber"
                                                    params={{
                                                        projectId: row.projectId,
                                                        ticketNumber: String(row.number),
                                                    }}
                                                    className="flex items-baseline gap-2.5"
                                                >
                                                    <span className="font-mono text-mono-sm text-muted-foreground">
                                                        {row.key}
                                                    </span>
                                                    <span className="font-medium">{row.title}</span>
                                                </Link>
                                            </TableRowLink>
                                        </TableHead>
                                        <TableCell
                                            label={t('tickets.project')}
                                            className="text-text-2"
                                        >
                                            {row.projectName}
                                        </TableCell>
                                        <TableCell label={t('tickets.status')}>
                                            <TicketStatusBadge
                                                status={row.status}
                                                waitingOn={null}
                                            />
                                        </TableCell>
                                        <TableCell
                                            align="end"
                                            label={t('tickets.runs')}
                                            className="tabular-nums"
                                        >
                                            {count(row.runs, locale)}
                                        </TableCell>
                                        <TableCell
                                            align="end"
                                            label={t('tickets.tokens')}
                                            className="tabular-nums"
                                        >
                                            <Tokens value={row.tokens} />
                                        </TableCell>
                                        <TableCell
                                            align="end"
                                            label={t('tickets.spent')}
                                            className="font-medium tabular-nums"
                                        >
                                            {money(row.spendUsd, locale)}
                                            <PartialMark runs={row.partialRuns} />
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )
                }
            </TableSection>
        </div>
    );
}
