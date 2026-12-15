import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type {
    NodeRunView,
    RunLogContext,
    RunLogEntry,
    RunLogInput,
    TicketDetail,
    TicketNode,
} from '@landed/contracts';
import {
    CodeLanguage,
    CopyButton,
    Tabs,
    TabsContent,
    TabsList,
    TabsTrigger,
} from '@landed/design-system';
import { TranslatedCodeEditor, useApiClient } from '@landed/web-shell';
import {
    ChevronDown,
    ChevronRight,
    FileDiff,
    GitBranch,
    KeyRound,
    Lock,
    PlugZap,
    Repeat,
    TerminalSquare,
    Ticket,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { runLogQueries } from '../../../entities/run-log';
import { runAgentOf } from '../../../entities/ticket';
import { AnalyzeWithAiButton } from '../../../features/analyze-with-ai';
import { RestartStepButton, RunFromStepButton, rerunOf } from '../../../features/rerun-step';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { dataText } from '../../../shared/lib/data-text';
import { clockOf, lineCount } from '../model/log';
import { loopAfter, type RunStep } from '../model/steps';
import { streamsText, Terminal } from './LogRows';

type EntryOf<K extends RunLogEntry['kind']> = Extract<RunLogEntry, { kind: K }>;

/** The panel's tabs. */
const PanelTab = { Inputs: 'inputs', Outputs: 'outputs', Prompt: 'prompt' } as const;
type PanelTab = (typeof PanelTab)[keyof typeof PanelTab];

/** How many lines of a value show before "Show all n lines". */
const VALUE_LINES = 6;

/** A rough count of a text's tokens, as the panel says it: about four characters each. */
const tokensOf = (text: string): number => Math.max(1, Math.round(text.length / 4));

export interface StepPanelProps {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    readonly step: RunStep;
    /** The step's log entries, for what arrived while it ran. */
    readonly entries: readonly RunLogEntry[];
    readonly workerName: string | null;
}

/**
 * Beside the log, for one step: its Inputs (each field, its value and where it came from;
 * secrets by name only), its Outputs (milestones as they arrived, then the output it chose
 * with its fields; a script's exit code and output) and the Prompt its agent got.
 */
export function StepPanel({ workspaceId, ticket, step, entries, workerName }: StepPanelProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const api = useApiClient();
    const run = step.run;
    const agent = run === null ? null : runAgentOf(ticket, run, step.node);
    const jobId = run?.jobId ?? null;
    const job = useQuery({
        ...runLogQueries.job(api, workspaceId, ticket.projectId, ticket.number, jobId ?? ''),
        enabled: jobId !== null,
    });
    const context = job.data?.context ?? null;
    const [tab, setTab] = useState<PanelTab>(PanelTab.Inputs);
    const inputCount = context === null ? 0 : context.inputs.length + context.secrets.length;
    const milestones = entries.flatMap((entry) =>
        entry.kind === 'event' && entry.event.type === 'milestone' ? [entry.event] : [],
    );
    // The MCP servers its last start had, as the worker reported them.
    const mcpServers =
        entries
            .flatMap((entry) =>
                entry.kind === 'event' && entry.event.type === 'mcpServers' ? [entry.event] : [],
            )
            .at(-1)?.servers ?? [];
    const outputCount = (run?.data ? Object.keys(run.data).length : 0) + milestones.length;
    const action = run === null ? null : rerunOf(ticket, run);
    const failedOutput =
        step.node?.outputs.find(({ key }) => key === run?.output)?.tone === 'failed';
    // A step that went wrong (or needed a loop's next try) offers its analysis.
    const troubled =
        run !== null &&
        (run.status === 'failed' ||
            run.status === 'stuck' ||
            (run.error !== null && run.status !== 'passed') ||
            failedOutput ||
            step.wentBack);
    return (
        <section
            aria-label={t('runTab.panel.label', { step: step.title })}
            className="flex min-w-0 flex-col rounded-box border border-line bg-background"
        >
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
                <p className="text-small text-muted-foreground">
                    {t('runTab.panel.step')}{' '}
                    <strong className="font-medium text-foreground">{step.title}</strong>
                    {agent !== null
                        ? ` · ${agent.version === null ? agent.name : t('run.agentVersion', { name: agent.name, version: agent.version })}`
                        : step.node?.agentName
                          ? ` · ${step.node.agentName}`
                          : ''}
                    {agent?.updatedFrom != null && (
                        <span
                            title={t('runTab.agent.updatedTitle')}
                            className="ms-2 inline-flex items-center rounded-full bg-info-bg px-1.5 py-0.5 text-caption whitespace-nowrap text-info-text"
                        >
                            {t('runTab.agent.updated', {
                                from: agent.updatedFrom,
                                to: agent.version,
                            })}
                        </span>
                    )}
                    {agent?.removed && (
                        <span className="ms-2 inline-flex items-center rounded-full bg-warn-bg px-1.5 py-0.5 text-caption whitespace-nowrap text-warn-text">
                            {t('runTab.agent.removed')}
                        </span>
                    )}
                    {agent?.draft && (
                        <span className="ms-2 inline-flex items-center rounded-full bg-tile-4 px-1.5 py-0.5 text-caption whitespace-nowrap text-tile-4-text">
                            {t('runTab.agent.draft')}
                        </span>
                    )}
                    {mcpServers.map((server) => (
                        <span
                            key={server.name}
                            title={
                                server.mode === 'all'
                                    ? t('runTab.panel.mcpAllTitle')
                                    : t(
                                          server.mode === 'only'
                                              ? 'runTab.panel.mcpOnlyTitle'
                                              : 'runTab.panel.mcpExcludeTitle',
                                          { tools: server.tools.join(', ') },
                                      )
                            }
                            className="ms-2 inline-flex items-center gap-1 rounded-full bg-info-bg px-1.5 py-0.5 text-caption whitespace-nowrap text-info-text"
                        >
                            <PlugZap aria-hidden="true" className="size-3" />
                            {server.mode === 'all' && server.toolCount === null
                                ? t('runTab.panel.mcpAll', { name: server.name })
                                : t('runTab.panel.mcpTools', {
                                      name: server.name,
                                      count: server.toolCount ?? server.tools.length,
                                  })}
                            {server.worker && (
                                <span className="rounded-[4px] bg-surface px-1 text-[0.625rem] font-semibold uppercase tracking-wide text-text-2">
                                    {t('runTab.panel.mcpWorker')}
                                </span>
                            )}
                        </span>
                    ))}
                    {(agent?.commandsMode ?? step.node?.agentCommandsMode) === 'all' && (
                        <span
                            title={t('runTab.panel.allCommandsTitle')}
                            className="ms-2 inline-flex items-center gap-1 rounded-full bg-warn-bg px-1.5 py-0.5 text-caption whitespace-nowrap text-warn-text"
                        >
                            <TerminalSquare aria-hidden="true" className="size-3" />
                            {t('runTab.panel.allCommands')}
                        </span>
                    )}
                </p>
                <span className="flex flex-wrap items-center gap-2">
                    {troubled && run !== null && <AnalyzeWithAiButton ticket={ticket} run={run} />}
                    {action === 'restart' && (
                        <RestartStepButton workspaceId={workspaceId} ticket={ticket} size="sm" />
                    )}
                    {action === 'runFrom' && (
                        <RunFromStepButton
                            workspaceId={workspaceId}
                            ticket={ticket}
                            nodeId={step.nodeId}
                            size="sm"
                        />
                    )}
                </span>
            </div>
            {run !== null && <RerunInfo run={run} title={step.title} />}
            <Tabs
                value={tab}
                onValueChange={(value) => setTab(value as PanelTab)}
                className="grid-cols-[minmax(0,1fr)] gap-0"
            >
                <TabsList className="px-2.5 pt-1">
                    <TabsTrigger value={PanelTab.Inputs}>
                        {t('runTab.panel.inputs')}
                        <Count value={inputCount + 1} />
                    </TabsTrigger>
                    <TabsTrigger value={PanelTab.Outputs}>
                        {t('runTab.panel.outputs')}
                        <Count value={outputCount} />
                    </TabsTrigger>
                    <TabsTrigger value={PanelTab.Prompt}>{t('runTab.panel.prompt')}</TabsTrigger>
                </TabsList>
                <TabsContent
                    value={PanelTab.Inputs}
                    className="grid-cols-[minmax(0,1fr)] gap-0 px-4 py-3"
                >
                    <Inputs
                        ticket={ticket}
                        step={step}
                        context={context}
                        loading={job.isPending && jobId !== null}
                        workerName={workerName}
                    />
                </TabsContent>
                <TabsContent
                    value={PanelTab.Outputs}
                    className="grid-cols-[minmax(0,1fr)] gap-0 px-4 py-3"
                >
                    <Outputs ticket={ticket} step={step} entries={entries} />
                </TabsContent>
                <TabsContent
                    value={PanelTab.Prompt}
                    className="grid-cols-[minmax(0,1fr)] gap-0 px-4 py-3"
                >
                    <Prompt step={step} context={context} />
                </TabsContent>
            </Tabs>
        </section>
    );
}

/**
 * How a person's restart touched this run: it was started again (who, the session, their
 * note), stopped by a restart or a jump, or left behind by a jump (superseded).
 */
function RerunInfo({ run, title }: { readonly run: NodeRunView; readonly title: string }) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const lines: string[] = [];
    if (run.rerun !== null) {
        lines.push(
            [
                run.rerun.kind === 'restart'
                    ? t('rerun.restartedBy', { name: run.rerun.by })
                    : t('rerun.jump', { step: title, name: run.rerun.by }),
                run.kind === 'agent'
                    ? t(run.rerun.fresh ? 'rerun.newSession' : 'rerun.sameSession')
                    : null,
            ]
                .filter(Boolean)
                .join(' · '),
        );
    }
    if (run.stoppedBy !== null) {
        lines.push(
            run.stoppedBy.kind === 'restart'
                ? t('rerun.restartedBy', { name: run.stoppedBy.by })
                : t('rerun.stoppedByJump', { name: run.stoppedBy.by }),
        );
    }
    if (run.superseded) lines.push(t('rerun.supersededText'));
    if (lines.length === 0) return null;
    return (
        <div className="mx-4 mt-2 flex flex-col gap-1.5 rounded-box border border-info-line bg-info-bg/50 px-3 py-2 text-small text-info-text">
            {lines.map((line) => (
                <p key={line}>{line}</p>
            ))}
            {run.rerun?.note && (
                <figure className="flex flex-col gap-1">
                    <figcaption className="text-text-2">
                        {t('rerun.noteBy', { name: run.rerun.by })}
                    </figcaption>
                    <blockquote className="rounded-box border-s-2 border-line-3 bg-background px-2.5 py-1.5 whitespace-pre-wrap text-foreground">
                        {run.rerun.note}
                    </blockquote>
                </figure>
            )}
        </div>
    );
}

function Count({ value }: { readonly value: number }) {
    return (
        <span className="rounded-full bg-surface px-1.5 text-[0.75rem] text-muted-foreground tabular-nums">
            {value}
        </span>
    );
}

/** A field: its name, a badge saying where it came from, then its value. */
function Field({
    name,
    badge,
    children,
}: {
    readonly name: string;
    readonly badge?: ReactNode;
    readonly children: ReactNode;
}) {
    return (
        <div className="flex flex-col gap-1.5 py-2">
            <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate font-mono text-mono-sm font-medium text-foreground">
                    {name}
                </p>
                {badge}
            </div>
            {children}
        </div>
    );
}

function Badge({
    icon: Icon,
    tone = 'muted',
    children,
}: {
    readonly icon?: typeof Ticket;
    readonly tone?: 'muted' | 'info' | 'warn' | 'ok';
    readonly children: ReactNode;
}) {
    const tones = {
        muted: 'bg-surface text-text-2',
        info: 'bg-info-bg text-info-text',
        warn: 'bg-warn-bg text-warn-text',
        ok: 'bg-ok-bg text-ok-text',
    } as const;
    return (
        <span
            className={`inline-flex max-w-[60%] shrink-0 items-center gap-1 truncate rounded-ctl px-1.5 py-0.5 font-mono text-[0.75rem] ${tones[tone]}`}
        >
            {Icon && <Icon aria-hidden="true" className="size-3 shrink-0" />}
            <span className="truncate">{children}</span>
        </span>
    );
}

/** A value in a box: its first lines, then "Show all n lines". */
function Value({ text, mono = true }: { readonly text: string; readonly mono?: boolean }) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const [all, setAll] = useState(false);
    const lines = text.split('\n');
    const long = lines.length > VALUE_LINES + 1;
    if (text.trim() === '') {
        return <p className="text-small text-muted-foreground italic">{t('runTab.panel.empty')}</p>;
    }
    return (
        <div className="flex flex-col gap-1 rounded-ctl border border-line bg-background px-2.5 py-2">
            <p
                className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${mono ? 'font-mono text-[0.8125rem] leading-5' : 'text-small'}`}
            >
                {all || !long ? text : lines.slice(0, VALUE_LINES).join('\n')}
            </p>
            {long && (
                <button
                    type="button"
                    onClick={() => setAll((value) => !value)}
                    className="self-start text-small text-link hover:underline"
                >
                    {all
                        ? t('runTab.showFewer')
                        : t('runTab.showAllLines', { count: lines.length })}
                </button>
            )}
        </div>
    );
}

/** An input's value as text: a string as it is, anything else as JSON. */
const valueText = (input: RunLogInput): string =>
    input.value === null
        ? ''
        : typeof input.value === 'string'
          ? input.value
          : JSON.stringify(input.value, null, 2);

/** An agent's input `@Write spec.spec` as its field name and its source. */
function refParts(name: string): { field: string; source: string } {
    const ref = /^@(.+)\.([^.]+)$/.exec(name);
    return ref ? { field: ref[2] ?? name, source: `{{${name}}}` } : { field: name, source: '' };
}

function Inputs({
    ticket,
    step,
    context,
    loading,
    workerName,
}: {
    readonly ticket: TicketDetail;
    readonly step: RunStep;
    readonly context: RunLogContext | null;
    readonly loading: boolean;
    readonly workerName: string | null;
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const [description, setDescription] = useState(false);
    const run = step.run;
    if (run === null)
        return <p className="text-small text-muted-foreground">{t('runTab.panel.notYet')}</p>;
    const templates = new Map(
        step.node === undefined
            ? []
            : blockInputsOf(ticket, step.node.id).map(({ name, value }) => [name, value]),
    );
    const repository = ticket.repositories[0];
    const count = (context?.inputs.length ?? 0) + (context?.secrets.length ?? 0) + 1;
    return (
        <div className="flex flex-col divide-y divide-line">
            <p className="flex items-center gap-2 pb-2 text-small text-muted-foreground">
                <Count value={count} />
                {t('runTab.panel.inputsCame', { time: clockOf(run.startedAt, i18n.language) })}
            </p>
            <Field
                name="ticket"
                badge={
                    <Badge icon={Ticket}>
                        {t('runTab.panel.ticketBadge', { key: ticket.key })}
                    </Badge>
                }
            >
                <div className="flex flex-col gap-1 rounded-ctl border border-line px-2.5 py-2">
                    <p className="text-small font-medium">{ticket.title}</p>
                    {ticket.description !== '' && (
                        <>
                            <p
                                className={`text-small whitespace-pre-wrap text-text-2 ${description ? '' : 'line-clamp-3'}`}
                            >
                                {ticket.description}
                            </p>
                            {lineCount(ticket.description) > 3 ||
                            ticket.description.length > 160 ? (
                                <button
                                    type="button"
                                    onClick={() => setDescription((value) => !value)}
                                    className="self-start text-small text-link hover:underline"
                                >
                                    {description
                                        ? t('runTab.panel.hideDescription')
                                        : t('runTab.panel.showDescription')}
                                </button>
                            ) : null}
                        </>
                    )}
                </div>
            </Field>
            {loading && (
                <p className="py-2 text-small text-muted-foreground">{t('runTab.loading')}</p>
            )}
            {!loading && context === null && run.jobId !== null && (
                <p className="py-2 text-small text-muted-foreground">
                    {t('runTab.panel.noContext')}
                </p>
            )}
            {context?.inputs.map((input) => {
                const { field, source } = refParts(input.name);
                const template = templates.get(input.name);
                return (
                    <Field
                        key={input.name}
                        name={field}
                        badge={
                            input.secret ? (
                                <Badge icon={KeyRound} tone="warn">
                                    {t('runTab.panel.secret')}
                                </Badge>
                            ) : source !== '' ? (
                                <Badge tone="info">{source}</Badge>
                            ) : template !== undefined ? (
                                <Badge tone="info">{template}</Badge>
                            ) : undefined
                        }
                    >
                        {input.secret ? <SecretValue /> : <Value text={valueText(input)} />}
                        {input.truncated && (
                            <p className="text-small text-muted-foreground">
                                {t('runTab.panel.valueCut')}
                            </p>
                        )}
                    </Field>
                );
            })}
            {repository !== undefined && step.kind !== 'start' && step.kind !== 'done' && (
                <Field
                    name="repository"
                    badge={
                        <Badge icon={GitBranch} tone="info">
                            {repository.key}
                        </Badge>
                    }
                >
                    <Value
                        mono={false}
                        text={t('runTab.panel.worktree', {
                            branch: ticket.branch,
                            main: repository.mainBranch,
                            worker: workerName ?? t('runTab.header.noWorker'),
                        })}
                    />
                </Field>
            )}
            {context?.secrets.map((name) => (
                <Field
                    key={`secret:${name}`}
                    name={name}
                    badge={
                        <Badge icon={KeyRound} tone="warn">
                            {t('runTab.panel.secretWorker')}
                        </Badge>
                    }
                >
                    <SecretValue />
                </Field>
            ))}
            {(context?.secrets.length ?? 0) > 0 && (
                <p className="pt-2 text-small text-muted-foreground">
                    {t('runTab.panel.secretNote')}
                </p>
            )}
        </div>
    );
}

function SecretValue() {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    return (
        <p className="flex items-center gap-3 rounded-ctl border border-dashed border-warn-line bg-warn-bg/50 px-2.5 py-2 text-small text-warn-text">
            <span aria-hidden="true" className="font-mono tracking-[0.2em]">
                ••••••••
            </span>
            <span className="flex-1">{t('runTab.panel.secretStays')}</span>
            <Lock aria-hidden="true" className="size-3.5" />
        </p>
    );
}

/** A library block's inputs on the map, by name, with the text they are filled from. */
function blockInputsOf(ticket: TicketDetail, nodeId: string): { name: string; value: string }[] {
    const node = ticket.graph.nodes.find(({ id }) => id === nodeId);
    return node?.kind === 'block' ? node.inputs.map(({ name, value }) => ({ name, value })) : [];
}

/** The steps that read a field of this step's output: `used by Write code`. */
function usersOf(ticket: TicketDetail, node: TicketNode | undefined, field: string): string[] {
    if (node === undefined) return [];
    const ref = `@${node.title}.${field}`;
    return ticket.graph.nodes.flatMap((other) => {
        if (other.kind === 'agent') {
            return other.inputs.includes(ref) || other.instructions.includes(ref)
                ? [other.title]
                : [];
        }
        if (other.kind === 'block') {
            return other.inputs.some(({ value }) => value.includes(ref)) ? [other.title] : [];
        }
        return [];
    });
}

function Outputs({
    ticket,
    step,
    entries,
}: {
    readonly ticket: TicketDetail;
    readonly step: RunStep;
    readonly entries: readonly RunLogEntry[];
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const run = step.run;
    if (run === null)
        return <p className="text-small text-muted-foreground">{t('runTab.panel.notYet')}</p>;
    const output = step.node?.outputs.find(({ key }) => key === run.output);
    const script = entries
        .filter((entry): entry is EntryOf<'script'> => entry.kind === 'script')
        .at(-1);
    const arrived = entries.flatMap((entry) =>
        entry.kind === 'event' && entry.event.type === 'milestone'
            ? [{ at: entry.event.at, kind: t('runTab.panel.milestone'), text: entry.event.label }]
            : [],
    );
    if (run.output !== null && run.finishedAt !== null) {
        arrived.push({
            at: run.finishedAt,
            kind: t('runTab.panel.output'),
            text: output?.label ?? run.output,
        });
    }
    const loop = loopAfter(ticket, run);
    const data = Object.entries(run.data ?? {});
    const tone =
        output?.tone === 'failed'
            ? 'err'
            : output?.key === 'done' || output?.tone === 'passed'
              ? 'ok'
              : 'warn';
    const card = {
        ok: 'border-ok-line bg-ok-bg/40',
        warn: 'border-warn-line bg-warn-bg/40',
        err: 'border-err-line bg-err-bg/40',
    }[tone];
    const changes = (run.repoChanges ?? []).filter(({ changedByJob }) => changedByJob);
    return (
        <div className="flex flex-col gap-3">
            {arrived.length > 0 && (
                <div className="flex flex-col gap-1">
                    <p className="text-caption tracking-wide text-muted-foreground uppercase">
                        {t('runTab.panel.asTheyArrived')}
                    </p>
                    <ul className="flex flex-col gap-0.5">
                        {arrived.map((item, index) => (
                            <li key={index} className="flex gap-2 text-small">
                                <span className="font-mono text-[0.75rem] leading-5 text-muted-foreground tabular-nums">
                                    {clockOf(item.at, i18n.language)}
                                </span>
                                <span className="font-mono text-[0.75rem] leading-5 font-medium text-link">
                                    {item.kind}
                                </span>
                                <span className="min-w-0 [overflow-wrap:anywhere]">
                                    {item.text}
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            {script !== undefined && (
                <div className="flex flex-col gap-2">
                    <p className="text-small text-text-2">
                        {t('runTab.panel.exitCode')}{' '}
                        <strong className="font-mono">{script.exitCode ?? '—'}</strong> ·{' '}
                        {(script.durationMs / 1000).toFixed(1)}s
                    </p>
                    <div className="overflow-hidden rounded-box">
                        <Terminal
                            text={[script.stdout, script.stderr].filter(Boolean).join('\n')}
                            truncated={script.truncated}
                            footer={streamsText(script, t)}
                        />
                    </div>
                </div>
            )}
            {run.output === null ? (
                <p className="text-small text-muted-foreground">
                    {run.status === 'running' || run.status === 'queued' || run.status === 'waiting'
                        ? t('runTab.panel.noOutputYet')
                        : (run.error ?? t('runTab.panel.noOutput'))}
                </p>
            ) : (
                <div className={`flex flex-col gap-1 rounded-box border px-3 py-2.5 ${card}`}>
                    <p className="flex items-center gap-2 text-small text-text-2">
                        {t('runTab.panel.chosenOutput')}
                        <span className="rounded-full bg-background/70 px-2 py-px text-small font-medium text-foreground">
                            {output?.label ?? run.output}
                        </span>
                    </p>
                    {data.map(([field, value]) => {
                        const users = usersOf(ticket, step.node, field);
                        return (
                            <Field
                                key={field}
                                name={field}
                                badge={
                                    users.length > 0 ? (
                                        <span className="text-small text-muted-foreground">
                                            {t('runTab.panel.usedBy', { list: users.join(', ') })}
                                        </span>
                                    ) : undefined
                                }
                            >
                                <Value text={dataText(value)} mono={false} />
                            </Field>
                        );
                    })}
                    {loop !== null && (
                        <p className="flex items-center gap-1.5 pt-1 text-small text-warn-text">
                            <Repeat aria-hidden="true" className="size-3.5" />
                            {t('runTab.panel.wentBack', {
                                target: loop.targetTitle,
                                count: loop.attempt,
                            })}
                        </p>
                    )}
                </div>
            )}
            {run.kind !== 'start' && run.kind !== 'done' && (
                <p className="flex items-center justify-between gap-2 border-t border-line pt-2 text-small text-text-2">
                    <span className="flex items-center gap-1.5">
                        <FileDiff aria-hidden="true" className="size-3.5" />
                        {t('runTab.panel.repoChanges')}
                    </span>
                    <span>
                        {run.repoChanges === null
                            ? '—'
                            : changes.length === 0
                              ? t('runTab.panel.noChanges')
                              : changes
                                    .map(({ key, files, insertions, deletions }) =>
                                        t('runTab.panel.changes', {
                                            key,
                                            files,
                                            insertions,
                                            deletions,
                                        }),
                                    )
                                    .join(' · ')}
                    </span>
                </p>
            )}
        </div>
    );
}

/** One section of a prompt: its heading and its text. */
interface PromptSection {
    readonly title: string;
    readonly body: string;
}

/** A prompt cut at its `#` and `##` headings. */
function sectionsOf(prompt: string): PromptSection[] {
    const sections: { title: string; lines: string[] }[] = [];
    for (const line of prompt.split('\n')) {
        const heading = /^#{1,2} (.+)$/.exec(line);
        if (heading) sections.push({ title: heading[1] ?? '', lines: [] });
        else if (sections.length === 0) sections.push({ title: '', lines: [line] });
        else sections.at(-1)?.lines.push(line);
    }
    return sections.map(({ title, lines }) => ({ title, body: lines.join('\n').trim() }));
}

function Prompt({
    step,
    context,
}: {
    readonly step: RunStep;
    readonly context: RunLogContext | null;
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const [raw, setRaw] = useState(false);
    const prompt = context?.prompt ?? null;
    const sections = useMemo(() => (prompt === null ? [] : sectionsOf(prompt)), [prompt]);
    if (prompt === null) {
        return (
            <p className="text-small text-muted-foreground">
                {step.kind === 'agent' ? t('runTab.panel.noPromptYet') : t('runTab.panel.noPrompt')}
            </p>
        );
    }
    const number = new Intl.NumberFormat(i18n.language);
    return (
        <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                    role="group"
                    aria-label={t('runTab.panel.promptView')}
                    className="inline-flex rounded-ctl border border-line p-0.5"
                >
                    {[false, true].map((value) => (
                        <button
                            key={String(value)}
                            type="button"
                            aria-pressed={raw === value}
                            onClick={() => setRaw(value)}
                            className={`rounded-[5px] px-2.5 py-0.5 text-small ${raw === value ? 'bg-surface font-medium text-foreground' : 'text-muted-foreground'}`}
                        >
                            {value ? t('runTab.panel.rawText') : t('runTab.panel.sections')}
                        </button>
                    ))}
                </div>
                <CopyButton
                    text={prompt}
                    label={t('runTab.panel.copyPrompt')}
                    copiedLabel={t('runTab.copied')}
                    className="border border-line"
                />
            </div>
            <p className="text-small text-muted-foreground">
                {t('runTab.panel.promptNote', { tokens: number.format(tokensOf(prompt)) })}
            </p>
            {raw ? (
                <TranslatedCodeEditor
                    value={prompt}
                    language={CodeLanguage.Markdown}
                    readOnly
                    maxHeight="40rem"
                    fieldLabel={t('runTab.panel.prompt')}
                />
            ) : (
                <ul className="flex flex-col gap-2">
                    {sections.map((section, index) => (
                        <PromptPart
                            key={index}
                            section={section}
                            open={index === 0 || /^(Task|Inputs)\b/.test(section.title)}
                            tokens={number.format(tokensOf(section.body))}
                        />
                    ))}
                </ul>
            )}
        </div>
    );
}

function PromptPart({
    section,
    open: openFirst,
    tokens,
}: {
    readonly section: PromptSection;
    readonly open: boolean;
    readonly tokens: string;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const [open, setOpen] = useState(openFirst);
    const [title, detail] = section.title.split(/:\s(.+)/);
    return (
        <li className="overflow-hidden rounded-box border border-line">
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((value) => !value)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-surface"
            >
                {open ? (
                    <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground" />
                ) : (
                    <ChevronRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
                )}
                <span className="text-small font-medium">
                    {title || t('runTab.panel.preamble')}
                </span>
                {detail && (
                    <span className="min-w-0 truncate rounded-ctl bg-surface px-1.5 text-small text-text-2">
                        {detail}
                    </span>
                )}
                <span className="ml-auto shrink-0 text-[0.75rem] text-muted-foreground">
                    {t('runTab.panel.tokens', { tokens })}
                </span>
            </button>
            {open && section.body !== '' && (
                <pre className="mx-2.5 mb-2.5 max-h-80 overflow-auto rounded-ctl border border-line px-2.5 py-2 font-mono text-[0.8125rem] leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {section.body}
                </pre>
            )}
        </li>
    );
}
