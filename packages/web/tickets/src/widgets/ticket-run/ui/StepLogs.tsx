import { useQuery } from '@tanstack/react-query';
import {
    isTicketFinished,
    type RunLogItem,
    type TicketDetail,
    type TicketNodeOutput,
} from '@landed/contracts';
import { Spinner, enter, useArrivals } from '@landed/design-system';
import { useApiClient } from '@landed/web-shell';
import { createContext, memo, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useRunLog, type RunLog } from '../../../entities/run-log';
import { ticketQueries } from '../../../entities/ticket';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { rowsOf, type LogRow } from '../model/log';
import { ALL_STEPS, stepsOf, type RunStep } from '../model/steps';
import { EventLine, toolName } from './LogRows';
import { LogEntry, RunLogView } from './RunLogView';

/**
 * A ticket's run log read once for everything on a screen that shows parts of it (Conductor:
 * a running step's tail, the inspector's Log tab): one stream, one copy of the entries.
 */
interface StepLogsValue {
    readonly workspaceId: string;
    readonly ticket: TicketDetail | undefined;
    readonly steps: readonly RunStep[];
    readonly log: RunLog;
    readonly live: boolean;
    readonly workerName: string | null;
    /** The entries of each run, in order. */
    readonly byRun: ReadonlyMap<string, readonly RunLogItem[]>;
}

const StepLogsContext = createContext<StepLogsValue | null>(null);

export interface StepLogsScopeProps {
    readonly workspaceId: string;
    readonly projectId: string;
    readonly ticketNumber: number;
    /** Whether the ticket still runs, so new entries may come. */
    readonly live: boolean;
    readonly workerName: string | null;
    readonly children: ReactNode;
}

/** Reads the ticket and its run log for the step logs inside it. */
export function StepLogsScope({
    workspaceId,
    projectId,
    ticketNumber,
    live,
    workerName,
    children,
}: StepLogsScopeProps) {
    const api = useApiClient();
    const ticket = useQuery({
        ...ticketQueries.detail(api, workspaceId, projectId, ticketNumber),
        refetchInterval: live ? 3_000 : false,
    });
    const log = useRunLog(workspaceId, projectId, ticketNumber, live);
    const steps = useMemo(() => (ticket.data ? stepsOf(ticket.data) : []), [ticket.data]);
    const byRun = useMemo(() => {
        const map = new Map<string, RunLogItem[]>();
        for (const item of log.items) {
            const list = map.get(item.runId);
            if (list) list.push(item);
            else map.set(item.runId, [item]);
        }
        return map;
    }, [log.items]);
    const value = useMemo(
        () => ({
            workspaceId,
            ticket: ticket.data,
            steps,
            log,
            live: live && (ticket.data === undefined || !isTicketFinished(ticket.data.status)),
            workerName,
            byRun,
        }),
        [workspaceId, ticket.data, steps, log, live, workerName, byRun],
    );
    return <StepLogsContext.Provider value={value}>{children}</StepLogsContext.Provider>;
}

function useStepLogs(): StepLogsValue | null {
    return useContext(StepLogsContext);
}

const NO_ITEMS: readonly RunLogItem[] = [];

/** How many rows the tail shows. */
const TAIL_ROWS = 6;

/**
 * The live end of one run's log, in a running step's card: its last six lines, one line each
 * (what the agent wrote, the tools it called, commands, skills and MCP calls, errors), new ones
 * sliding in, the box keeping to its end. Expanded, every row of the step in full, as the
 * ticket's Run tab shows them.
 */
export function StepLogTail({
    runId,
    expanded,
}: {
    readonly runId: string;
    readonly expanded: boolean;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const scope = useStepLogs();
    const items = scope?.byRun.get(runId) ?? NO_ITEMS;
    const rows = useMemo(() => rowsOf(items), [items]);
    const loaded = scope?.log.loaded ?? false;
    const isNew = useArrivals(
        rows.map(({ id }) => String(id)),
        { ready: loaded, scope: runId },
    );
    const box = useRef<HTMLDivElement>(null);
    const atEnd = useRef(true);
    useEffect(() => {
        const element = box.current;
        if (element !== null && atEnd.current) element.scrollTop = element.scrollHeight;
    }, [rows.length, expanded]);
    if (scope === null) return null;
    const step = scope.steps.find(({ key }) => key === runId);
    if (!loaded && rows.length === 0) {
        return (
            <p className="flex items-center gap-2 text-small text-muted-foreground">
                <Spinner className="size-3" />
                {t('runTab.log.reading')}
            </p>
        );
    }
    if (rows.length === 0) {
        return <p className="text-small text-muted-foreground">{t('runTab.log.noEntries')}</p>;
    }
    if (expanded) {
        const running = step?.run?.status === 'running' || step?.run?.status === 'queued';
        return (
            <div
                ref={box}
                onScroll={(event) => {
                    const element = event.currentTarget;
                    atEnd.current =
                        element.scrollHeight - element.scrollTop - element.clientHeight < 40;
                }}
                tabIndex={0}
                aria-label={t('runTab.log.entries')}
                className="max-h-[28rem] overflow-y-auto rounded-ctl border border-line bg-background px-3 py-2 focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
            >
                <ol className="flex flex-col gap-2">
                    {rows.map((row) => (
                        <LogEntry
                            key={row.id}
                            row={row}
                            entering={isNew(String(row.id))}
                            marked={false}
                            running={running}
                            agentName={step?.node?.agentName ?? step?.title ?? ''}
                            stepTitle={step?.title ?? ''}
                            workerName={scope.workerName}
                            outputs={step?.node?.outputs}
                        />
                    ))}
                </ol>
            </div>
        );
    }
    const tail = rows.slice(-TAIL_ROWS);
    return (
        <div
            ref={box}
            role="log"
            aria-label={t('runTab.log.tail')}
            className="overflow-hidden rounded-ctl bg-muted-bg/70 px-3 py-2 font-mono text-mono-sm leading-5"
        >
            <ol className="flex flex-col">
                {tail.map((row) => (
                    <TailLine
                        key={row.id}
                        row={row}
                        entering={isNew(String(row.id))}
                        outputs={step?.node?.outputs}
                    />
                ))}
            </ol>
        </div>
    );
}

/** One row of the tail, on one line. */
const TailLine = memo(function TailLine({
    row,
    entering,
    outputs,
}: {
    readonly row: LogRow;
    readonly entering: boolean;
    readonly outputs: readonly TicketNodeOutput[] | undefined;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const line = (tone: string, text: string, mark: string) => (
        <li {...enter(entering)} className={`flex min-w-0 gap-2 ${tone}`}>
            <span aria-hidden="true" className="w-3 shrink-0 text-faint">
                {mark}
            </span>
            <span className="min-w-0 truncate">{text}</span>
        </li>
    );
    switch (row.type) {
        case 'start':
            return line(
                'text-muted-foreground',
                t('runTab.log.tailStart', {
                    agent: row.entry.agentName,
                    session:
                        row.entry.session === 'new'
                            ? t('runTab.log.tailNew')
                            : t('runTab.log.tailResumed'),
                }),
                '▸',
            );
        case 'message':
            return line('text-foreground', firstLine(row.entry.text), '›');
        case 'tool': {
            const failed = row.result?.isError === true;
            // A command reads as one: `$ npm test`; other tools by their name.
            const name = row.call.tool === 'Bash' ? '' : toolName(row.call.tool, t);
            return line(
                failed ? 'text-err-text' : 'text-text-2',
                `${[name, row.call.summary].filter((part) => part !== '').join(' ')}${failed ? ` — ${firstLine(row.result?.text ?? '')}` : ''}`,
                row.call.tool === 'Bash' ? '$' : '·',
            );
        }
        case 'event':
            return (
                <li {...enter(entering)} className="min-w-0 truncate font-sans text-small">
                    <EventLine event={row.event} />
                </li>
            );
        case 'note':
            return line(
                row.entry.level === 'error'
                    ? 'text-err-text'
                    : row.entry.level === 'warn'
                      ? 'text-warn-text'
                      : 'text-muted-foreground',
                firstLine(row.entry.text),
                row.entry.level === 'info' ? '·' : '!',
            );
        case 'script':
            return line(
                row.entry.exitCode === 0 ? 'text-text-2' : 'text-err-text',
                `${row.entry.command} → ${row.entry.exitCode === null ? t('runTab.log.tailNoExit') : t('runTab.log.tailExit', { code: row.entry.exitCode })}`,
                '$',
            );
        case 'result': {
            const output = outputs?.find(({ key }) => key === row.entry.output);
            return line(
                row.entry.ok ? 'text-ok-text' : 'text-err-text',
                row.entry.ok
                    ? t('runTab.log.tailDone', { output: output?.label ?? row.entry.output ?? '' })
                    : firstLine(row.entry.message ?? t('runTab.log.tailFailed')),
                row.entry.ok ? '✓' : '✕',
            );
        }
        case 'cut':
            return line('text-warn-text', t('runTab.log.tailCut'), '!');
    }
});

/** The first line of a text, without Markdown marks at its start. */
function firstLine(text: string): string {
    const line = text.split('\n').find((one) => one.trim() !== '') ?? '';
    return line.replace(/^\s*(#{1,6}\s+|[-*>]\s+|\d+\.\s+)/, '').trim();
}

/**
 * The full live log of one step of the plan: every try of its block (a loop's or a retry's
 * tries one after another, each under its own header), with the ticket Run tab's filters,
 * search and "Jump to now".
 */
export function StepLogFull({ nodeId }: { readonly nodeId: string }) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const scope = useStepLogs();
    const tries = useMemo(
        () => (scope?.steps ?? []).filter((step) => step.nodeId === nodeId && step.run !== null),
        [scope?.steps, nodeId],
    );
    const [picked, setPicked] = useState<string | null>(null);
    if (scope === null) return null;
    const ticket = scope.ticket;
    if (ticket === undefined) {
        return <span aria-hidden="true" className="m-skel block h-64 w-full rounded-box" />;
    }
    if (tries.length === 0) {
        return <p className="text-body text-muted-foreground">{t('runTab.log.notRunYet')}</p>;
    }
    const selected =
        picked !== null && tries.some(({ key }) => key === picked)
            ? picked
            : tries.length === 1
              ? (tries[0]?.key ?? ALL_STEPS)
              : ALL_STEPS;
    return (
        <RunLogView
            workspaceId={scope.workspaceId}
            ticket={ticket}
            steps={tries}
            selected={selected}
            items={scope.log.items}
            loaded={scope.log.loaded}
            workerName={scope.workerName}
            live={scope.live}
            onSelect={(key) => setPicked(key === selected && tries.length > 1 ? null : key)}
        />
    );
}
