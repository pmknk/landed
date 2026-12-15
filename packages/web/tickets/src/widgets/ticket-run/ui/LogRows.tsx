import { useState, type ReactNode } from 'react';
import type { RunEvent, RunLogEntry, TicketNodeOutput } from '@landed/contracts';
import { CodeLanguage, CopyButton, Spinner, enter } from '@landed/design-system';
import { TranslatedCodeEditor, TranslatedMarkdown } from '@landed/web-shell';
import type { TFunction } from 'i18next';
import {
    AlertTriangle,
    Bot,
    BookOpen,
    Check,
    ChevronDown,
    ChevronRight,
    CircleCheck,
    CircleX,
    FilePen,
    FilePlus,
    FileText,
    Flag,
    FolderSearch,
    Globe,
    History,
    Info,
    Plug,
    Play,
    Scissors,
    Search,
    Sparkles,
    SquareTerminal,
    UserRound,
    type LucideIcon,
    NotebookPen,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { usd } from '../../../shared/lib/time';
import { ASK_PERSON_CALL, inputOf, lineCount, type LogRow } from '../model/log';

type T = TFunction<typeof TICKETS_NAMESPACE>;
type EntryOf<K extends RunLogEntry['kind']> = Extract<RunLogEntry, { kind: K }>;

/** How many lines of a tool's result show before "Show all n lines". */
const SHOWN_LINES = 16;

/** The tools' icons, by the name `claude` gives them. */
const TOOL_ICONS: Record<string, LucideIcon> = {
    Bash: SquareTerminal,
    Read: FileText,
    Edit: FilePen,
    MultiEdit: FilePen,
    NotebookEdit: FilePen,
    Write: FilePlus,
    Grep: Search,
    Glob: FolderSearch,
    WebFetch: Globe,
    WebSearch: Search,
    Skill: Sparkles,
    Agent: Bot,
    Task: Bot,
};

/** A tool's name as a row shows it: Landed's own tools and MCP tools without their prefix. */
export function toolName(tool: string, t: T): string {
    if (tool === ASK_PERSON_CALL) return t('runTab.tool.askPerson');
    if (tool.startsWith('mcp__landed__')) {
        const name = tool.slice('mcp__landed__'.length);
        if (name.endsWith('_memory')) return t('runTab.tool.memory');
        return name.replace(/_/g, ' ');
    }
    const mcp = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/.exec(tool);
    if (mcp) return `${mcp[1]} · ${mcp[2]}`;
    return tool;
}

const iconOf = (tool: string): LucideIcon =>
    TOOL_ICONS[tool] ??
    (tool.endsWith('_memory') ? BookOpen : tool.startsWith('mcp__') ? Plug : Sparkles);

/** The language a file is shown in, by its extension. */
function languageOf(path: string): CodeLanguage {
    const extension = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? '';
    if (['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts'].includes(extension)) {
        return CodeLanguage.JavaScript;
    }
    if (extension === 'py') return CodeLanguage.Python;
    if (extension === 'json') return CodeLanguage.Json;
    if (extension === 'yml' || extension === 'yaml') return CodeLanguage.Yaml;
    if (extension === 'md') return CodeLanguage.Markdown;
    if (extension === 'sh' || extension === 'bash') return CodeLanguage.Bash;
    return CodeLanguage.Plain;
}

/** `src/checkout/cart.ts` from an absolute path inside a ticket's worktree. */
export function shortPath(path: string): string {
    const inWorktree = /\/tickets\/[^/]+\/[^/]+\/(.+)$/.exec(path);
    return inWorktree?.[1] ?? path;
}

/** The left column: the entry's time. */
function Time({ children }: { readonly children: ReactNode }) {
    return (
        <span className="w-16 shrink-0 pt-1.5 font-mono text-[0.75rem] leading-5 text-muted-foreground tabular-nums">
            {children}
        </span>
    );
}

/** A row of the log: its time, then its content. */
export function Row({
    time,
    children,
    entryId,
    marked = false,
    entering = false,
}: {
    readonly time: string;
    readonly children: ReactNode;
    /** The log entry it shows, for a link to it (`?entry=`). */
    readonly entryId?: number;
    /** Marked: the entry a link opened. */
    readonly marked?: boolean;
    /** It arrived while the log was open: it slides in. */
    readonly entering?: boolean;
}) {
    return (
        <li
            data-entry={entryId}
            {...enter(entering)}
            aria-current={marked ? 'true' : undefined}
            className={`flex min-w-0 scroll-mt-16 gap-3 ${marked ? '-mx-2 rounded-ctl bg-info-bg/60 px-2 py-1 ring-2 ring-info-line' : ''}`}
        >
            <Time>{time}</Time>
            <div className="min-w-0 flex-1">{children}</div>
        </li>
    );
}

/** A thin band: a milestone, a check, an output, a loop. */
function Band({
    tone,
    icon: Icon,
    children,
}: {
    readonly tone: 'info' | 'warn' | 'ok' | 'err' | 'muted';
    readonly icon: LucideIcon;
    readonly children: ReactNode;
}) {
    const tones = {
        info: 'bg-info-bg text-info-text',
        warn: 'bg-warn-bg text-warn-text',
        ok: 'bg-ok-bg text-ok-text',
        err: 'bg-err-bg text-err-text',
        muted: 'bg-surface text-text-2',
    } as const;
    return (
        <div
            className={`flex items-start gap-2 rounded-ctl px-2.5 py-1.5 text-small ${tones[tone]}`}
        >
            <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
        </div>
    );
}

/** A plain line with an icon: instructions, skills, a resumed session. */
function Plain({
    icon: Icon,
    children,
}: {
    readonly icon: LucideIcon;
    readonly children: ReactNode;
}) {
    return (
        <p className="flex items-start gap-2 py-1 text-small text-text-2">
            <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
        </p>
    );
}

/** What happened inside the run, in a line. */
export function EventLine({ event }: { readonly event: RunEvent }) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    switch (event.type) {
        case 'instructions':
            return (
                <Plain icon={BookOpen}>
                    {t('runTab.event.instructions', {
                        list: event.instructions
                            .map(({ name, repositoryKey }) =>
                                repositoryKey === null ? name : `${name} (${repositoryKey})`,
                            )
                            .join(', '),
                    })}
                </Plain>
            );
        case 'skills':
            return (
                <Plain icon={Sparkles}>
                    {event.skills.length === 0
                        ? t('runTab.event.repositorySkills')
                        : t('runTab.event.skills', {
                              count: event.skills.length,
                              list: event.skills.map(({ name }) => name).join(', '),
                          })}
                </Plain>
            );
        case 'milestone': {
            const fields = Object.entries(event.data)
                .map(([name, value]) => `${name}: ${value}`)
                .join(' · ');
            return (
                <Band tone="info" icon={Flag}>
                    {t('runTab.event.milestone')} ·{' '}
                    <strong className="font-medium">{event.label}</strong>
                    {fields ? ` · ${fields}` : ''}
                    {event.rule ? ` → ${event.rule.blockName} → ${event.rule.outputLabel}` : ''}
                </Band>
            );
        }
        case 'checkFailed':
            return (
                <Band tone="warn" icon={AlertTriangle}>
                    {t(event.retried ? 'runTab.event.checkRetried' : 'runTab.event.checkGaveUp', {
                        message: event.message,
                        count: event.tryNumber,
                    })}
                </Band>
            );
        case 'resumed':
            return <Plain icon={History}>{t('runTab.event.resumed')}</Plain>;
        case 'resumeFallback':
            return (
                <Band tone="warn" icon={History}>
                    {event.message}
                </Band>
            );
        case 'ticketUpdated':
            return (
                <Band tone="ok" icon={NotebookPen}>
                    {t('runTab.event.ticketUpdated', {
                        agent: event.agentName,
                        block: event.blockTitle,
                    })}{' '}
                    <strong className="font-medium">{event.changes.join('; ')}</strong>
                </Band>
            );
    }
}

/** "Write code started · Developer · sonnet on mac-studio · new session". */
export function StartBanner({
    entry,
    title,
    workerName,
}: {
    readonly entry: EntryOf<'start'>;
    readonly title: string;
    readonly workerName: string | null;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    return (
        <div className="flex items-start gap-2 rounded-box bg-info-bg px-3 py-2 text-small text-info-text">
            <Play aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">
                <strong className="font-medium">{title}</strong>{' '}
                {[
                    t('runTab.start.started'),
                    entry.agentName,
                    entry.model === null
                        ? null
                        : workerName === null
                          ? entry.model
                          : t('runTab.start.modelOn', { model: entry.model, worker: workerName }),
                    entry.session === 'resumed'
                        ? t('runTab.start.resumed')
                        : t('runTab.start.newSession'),
                ]
                    .filter((part) => part !== null)
                    .join(' · ')}
            </span>
        </div>
    );
}

/** What the agent wrote: its name, then the Markdown. */
export function MessageRow({
    entry,
    agentName,
}: {
    readonly entry: EntryOf<'message'>;
    readonly agentName: string;
}) {
    return (
        <div className="flex gap-2.5 py-0.5">
            <span
                aria-hidden="true"
                className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-ctl bg-info-bg text-info-text"
            >
                <Bot className="size-3.5" />
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
                <p className="text-small font-medium text-foreground">{agentName}</p>
                <TranslatedMarkdown compact className="text-body text-foreground">
                    {entry.text}
                </TranslatedMarkdown>
            </div>
        </div>
    );
}

/** What a row's right side says about a tool's result: lines, matches, the exit code. */
function toolMeta(
    call: EntryOf<'toolCall'>,
    result: EntryOf<'toolResult'> | null,
    t: T,
): { text: string | null; exit: string | null } {
    const input = inputOf(call);
    const seconds =
        result === null
            ? null
            : `${((Date.parse(result.at) - Date.parse(call.at)) / 1000).toFixed(1)}s`;
    if (call.tool === 'Edit' || call.tool === 'MultiEdit' || call.tool === 'Write') {
        const added = lineCount(String(input['new_string'] ?? input['content'] ?? ''));
        const removed = lineCount(String(input['old_string'] ?? ''));
        return { text: `+${added} −${removed}`, exit: null };
    }
    if (result === null) return { text: null, exit: null };
    const lines = lineCount(result.text);
    switch (call.tool) {
        case 'Read':
            return { text: t('runTab.tool.lines', { count: lines }), exit: null };
        case 'Grep':
            return {
                text: [t('runTab.tool.matches', { count: lines }), seconds].join(' · '),
                exit: null,
            };
        case 'Glob':
            return { text: t('runTab.tool.files', { count: lines }), exit: null };
        case 'Bash': {
            const code = /^Exit code (\d+)/m.exec(result.text)?.[1];
            return {
                text: seconds,
                exit: result.isError ? t('runTab.tool.exit', { code: code ?? '≠ 0' }) : null,
            };
        }
        default:
            return { text: seconds, exit: null };
    }
}

/** A tool call: its icon, name and what it was called on; opens to what came back. */
export function ToolRow({
    call,
    result,
    running,
}: {
    readonly call: EntryOf<'toolCall'>;
    readonly result: EntryOf<'toolResult'> | null;
    /** Whether the step still runs (a call without a result is then under way). */
    readonly running: boolean;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const [open, setOpen] = useState(false);
    const Icon = iconOf(call.tool);
    const meta = toolMeta(call, result, t);
    const failed = result?.isError === true;
    const pending = result === null && running;
    const summary = ['Read', 'Edit', 'Write', 'MultiEdit'].includes(call.tool)
        ? shortPath(call.summary)
        : call.summary;
    return (
        <div
            className={`overflow-hidden rounded-box border bg-background ${failed ? 'border-err-line' : 'border-line'}`}
        >
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((value) => !value)}
                className="flex w-full min-w-0 items-center gap-2.5 px-3 py-1.5 text-left hover:bg-surface focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
            >
                <Icon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="shrink-0 font-mono text-mono-sm font-medium text-foreground">
                    {toolName(call.tool, t)}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-mono-sm text-text-2">
                    {summary}
                </span>
                {meta.text !== null && (
                    <span className="shrink-0 text-small text-muted-foreground tabular-nums">
                        {pending ? t('runTab.tool.running', { time: meta.text }) : meta.text}
                    </span>
                )}
                {meta.exit !== null && (
                    <span className="shrink-0 rounded-[4px] bg-err-bg px-1.5 font-mono text-[0.75rem] text-err-text">
                        {meta.exit}
                    </span>
                )}
                {pending ? (
                    <Spinner className="size-3.5 shrink-0 text-link" />
                ) : failed ? (
                    <CircleX aria-hidden="true" className="size-3.5 shrink-0 text-err" />
                ) : result !== null ? (
                    <Check aria-hidden="true" className="size-3.5 shrink-0 text-ok" />
                ) : null}
                <span className="sr-only">
                    {pending
                        ? t('runTab.tool.pending')
                        : failed
                          ? t('runTab.tool.failed')
                          : result !== null
                            ? t('runTab.tool.done')
                            : ''}
                </span>
                {open ? (
                    <ChevronDown
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-muted-foreground"
                    />
                ) : (
                    <ChevronRight
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-muted-foreground"
                    />
                )}
            </button>
            {open && <ToolDetail call={call} result={result} />}
        </div>
    );
}

/** What a tool call was given and gave back, by tool: a terminal, a diff, a file, text. */
function ToolDetail({
    call,
    result,
}: {
    readonly call: EntryOf<'toolCall'>;
    readonly result: EntryOf<'toolResult'> | null;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const input = inputOf(call);
    const filePath = String(input['file_path'] ?? input['notebook_path'] ?? '');
    if (call.tool === 'Edit' || call.tool === 'MultiEdit') {
        const removed = String(input['old_string'] ?? '');
        const added = String(input['new_string'] ?? '');
        return (
            <div className="border-t border-line">
                <p className="bg-surface px-3 py-1 font-mono text-mono-sm text-link">
                    {shortPath(filePath)}
                </p>
                <pre
                    aria-label={t('runTab.tool.diff')}
                    className="max-h-80 overflow-auto font-mono text-[0.8125rem] leading-5"
                >
                    {removed !== '' &&
                        removed.split('\n').map((line, index) => (
                            <span key={`-${index}`} className="block bg-err-bg px-3 text-err-text">
                                - {line}
                            </span>
                        ))}
                    {added.split('\n').map((line, index) => (
                        <span key={`+${index}`} className="block bg-ok-bg px-3 text-ok-text">
                            + {line}
                        </span>
                    ))}
                </pre>
                {result !== null && <ResultNote result={result} />}
            </div>
        );
    }
    if (call.tool === 'Write') {
        return (
            <div className="border-t border-line p-2">
                <TranslatedCodeEditor
                    value={String(input['content'] ?? '')}
                    language={languageOf(filePath)}
                    readOnly
                    maxHeight="20rem"
                    fieldLabel={shortPath(filePath)}
                />
            </div>
        );
    }
    if (call.tool === 'Read' && result !== null && !result.isError) {
        return (
            <div className="border-t border-line p-2">
                <TranslatedCodeEditor
                    value={result.text.replace(/^ *\d+\t/gm, '')}
                    language={languageOf(filePath)}
                    readOnly
                    maxHeight="20rem"
                    fieldLabel={shortPath(filePath)}
                />
                {result.truncated && <ResultNote result={result} />}
            </div>
        );
    }
    if (call.tool === 'Bash') {
        const command = String(input['command'] ?? call.summary);
        return (
            <Terminal
                text={
                    result?.text.startsWith(`$ ${command}`)
                        ? result.text
                        : `$ ${command}\n${result?.text ?? ''}`
                }
                failed={result?.isError === true}
                truncated={result?.truncated === true}
                bytes={result?.bytes ?? 0}
            />
        );
    }
    return (
        <div className="flex flex-col gap-2 border-t border-line px-3 py-2">
            {Object.keys(input).length > 0 && (
                <pre className="max-h-48 overflow-auto rounded-ctl bg-surface px-2.5 py-1.5 font-mono text-[0.75rem] leading-5 whitespace-pre-wrap text-text-2 [overflow-wrap:anywhere]">
                    {JSON.stringify(input, null, 2)}
                </pre>
            )}
            {result === null ? (
                <p className="text-small text-muted-foreground">{t('runTab.tool.noResult')}</p>
            ) : (
                <Clipped text={result.text} className="text-text-2" />
            )}
            {result !== null && result.truncated && <ResultNote result={result} />}
        </div>
    );
}

/** That a result was cut, and its whole size. */
function ResultNote({ result }: { readonly result: EntryOf<'toolResult'> }) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    if (!result.truncated) return null;
    return (
        <p className="px-3 py-1 text-small text-muted-foreground">
            {t('runTab.tool.cut', { size: Math.round(result.bytes / 1024) })}
        </p>
    );
}

/** A text that shows its first lines until "Show all n lines". */
function Clipped({ text, className = '' }: { readonly text: string; readonly className?: string }) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const [all, setAll] = useState(false);
    const lines = text.split('\n');
    const long = lines.length > SHOWN_LINES + 2;
    return (
        <div className="flex flex-col gap-1">
            <pre
                className={`max-h-[32rem] overflow-auto font-mono text-[0.8125rem] leading-5 whitespace-pre-wrap [overflow-wrap:anywhere] ${className}`}
            >
                {all || !long ? text : lines.slice(0, SHOWN_LINES).join('\n')}
            </pre>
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

/** A command's output, as a terminal shows it: the first lines, then "Show all n lines". */
export function Terminal({
    text,
    failed = false,
    truncated = false,
    bytes = 0,
    footer,
}: {
    readonly text: string;
    readonly failed?: boolean;
    readonly truncated?: boolean;
    readonly bytes?: number;
    readonly footer?: ReactNode;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const [all, setAll] = useState(false);
    const lines = text.replace(/\n$/, '').split('\n');
    const long = lines.length > SHOWN_LINES + 2;
    return (
        // A terminal is dark in both themes.
        <div className="bg-[#0b0c10] text-[#e5e7eb]">
            <pre
                className={`max-h-[32rem] overflow-auto px-3 py-2 font-mono text-[0.8125rem] leading-5 whitespace-pre-wrap [overflow-wrap:anywhere] `}
            >
                {(all || !long ? lines : lines.slice(0, SHOWN_LINES)).map((line, index) => (
                    <span
                        key={index}
                        className={`block ${/^\s*(✗|×|FAIL|Error|AssertionError)/.test(line) ? 'text-[#f87171]' : /^\s*(✓|√|PASS)/.test(line) ? 'text-[#4ade80]' : ''}`}
                    >
                        {line || ' '}
                    </span>
                ))}
            </pre>
            <div className="flex items-center justify-between gap-2 border-t border-white/10 px-3 py-1.5 text-small">
                {long ? (
                    <button
                        type="button"
                        onClick={() => setAll((value) => !value)}
                        className="text-[#93c5fd] hover:underline"
                    >
                        {all
                            ? t('runTab.showFewer')
                            : t('runTab.showAllLines', { count: lines.length })}
                    </button>
                ) : (
                    <span className="text-[#9ca3af]">{footer}</span>
                )}
                {truncated && (
                    <span className="text-[#9ca3af]">
                        {t('runTab.tool.cut', { size: Math.round(bytes / 1024) })}
                    </span>
                )}
                <CopyButton
                    text={text}
                    label={t('runTab.copy')}
                    copiedLabel={t('runTab.copied')}
                    className="text-[#d1d5db] hover:bg-white/10 hover:text-white"
                />
            </div>
        </div>
    );
}

/** A script's run: its command, its output's tail and its exit code. */
export function ScriptRow({ entry }: { readonly entry: EntryOf<'script'> }) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const ok = entry.exitCode === 0;
    const output = [entry.stdout, entry.stderr].filter((part) => part !== '').join('\n');
    return (
        <div
            className={`overflow-hidden rounded-box border ${ok ? 'border-line' : 'border-err-line'}`}
        >
            <p className="flex items-center gap-2.5 px-3 py-1.5">
                <SquareTerminal aria-hidden="true" className="size-3.5 text-muted-foreground" />
                <span className="font-mono text-mono-sm font-medium">
                    {t('runTab.script.name')}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-mono-sm text-text-2">
                    {entry.name} · {entry.command}
                </span>
                <span className="text-small text-muted-foreground tabular-nums">
                    {(entry.durationMs / 1000).toFixed(1)}s
                </span>
                <span
                    className={`rounded-[4px] px-1.5 font-mono text-[0.75rem] ${ok ? 'bg-ok-bg text-ok-text' : 'bg-err-bg text-err-text'}`}
                >
                    {entry.exitCode === null
                        ? t('runTab.script.noExit')
                        : t('runTab.tool.exit', { code: entry.exitCode })}
                </span>
            </p>
            <Terminal text={output} truncated={entry.truncated} footer={streamsText(entry, t)} />
        </div>
    );
}

/** "stdout · 3 lines · stderr empty". */
export function streamsText(entry: EntryOf<'script'>, t: T): string {
    return [
        t('runTab.script.stdout', { count: entry.stdoutLines }),
        entry.stderrLines === 0
            ? t('runTab.script.stderrEmpty')
            : t('runTab.script.stderr', { count: entry.stderrLines }),
    ].join(' · ');
}

/** The output a run gave: "Output Done · 3 fields · $0.21 · 7 turns". */
export function ResultBand({
    entry,
    output,
}: {
    readonly entry: EntryOf<'result'>;
    readonly output: TicketNodeOutput | undefined;
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    if (!entry.ok) {
        return (
            <Band tone="err" icon={CircleX}>
                {entry.message ?? t('runTab.result.failed')}
            </Band>
        );
    }
    const tone = output?.tone === 'failed' ? 'err' : 'ok';
    const parts = [
        output !== undefined && output.fields.length > 0
            ? t('runTab.result.fields', { count: output.fields.length })
            : null,
        entry.costUsd !== null ? usd(entry.costUsd, i18n.language) : null,
        entry.turns !== null ? t('run.turns', { count: entry.turns }) : null,
    ].filter((part) => part !== null);
    return (
        <Band tone={output?.key === 'done' || tone === 'ok' ? 'ok' : tone} icon={CircleCheck}>
            {t('runTab.result.output')}{' '}
            <strong className="font-medium">{output?.label ?? entry.output}</strong>
            {parts.length > 0 ? ` · ${parts.join(' · ')}` : ''}
        </Band>
    );
}

/** A plain line of the worker: a warning, an error. */
export function NoteRow({ entry }: { readonly entry: EntryOf<'note'> }) {
    if (entry.level === 'info') return <Plain icon={Info}>{entry.text}</Plain>;
    return (
        <Band tone={entry.level === 'error' ? 'err' : 'warn'} icon={AlertTriangle}>
            {entry.text}
        </Band>
    );
}

/** Where Landed stopped keeping the step's log. */
export function CutRow({ entry }: { readonly entry: EntryOf<'cut'> }) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    return (
        <Band tone="muted" icon={Scissors}>
            {t('runTab.cutHere', { count: entry.entries, size: Math.round(entry.bytes / 1024) })}
        </Band>
    );
}

/** The question an agent asked a person, and the answer once it came. */
export function QuestionRow({
    call,
    result,
}: {
    readonly call: EntryOf<'toolCall'>;
    readonly result: EntryOf<'toolResult'> | null;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const input = inputOf(call);
    return (
        <div className="flex flex-col gap-1.5 rounded-box border border-warn-line bg-warn-bg/50 px-3 py-2">
            <p className="flex items-center gap-2 text-small font-medium text-warn-text">
                <UserRound aria-hidden="true" className="size-3.5" />
                {t('runTab.question.asks')}
            </p>
            <TranslatedMarkdown compact>{String(input['question'] ?? '')}</TranslatedMarkdown>
            {result !== null && (
                <p className="text-small text-text-2 [overflow-wrap:anywhere]">{result.text}</p>
            )}
        </div>
    );
}

/** One row of the log, drawn by its type. */
export function LogRowView({
    row,
    running,
    agentName,
    stepTitle,
    workerName,
    outputOf,
}: {
    readonly row: LogRow;
    readonly running: boolean;
    readonly agentName: string;
    readonly stepTitle: string;
    readonly workerName: string | null;
    readonly outputOf: (key: string | null) => TicketNodeOutput | undefined;
}) {
    switch (row.type) {
        case 'start':
            return <StartBanner entry={row.entry} title={stepTitle} workerName={workerName} />;
        case 'message':
            return <MessageRow entry={row.entry} agentName={agentName} />;
        case 'tool':
            return row.call.tool === ASK_PERSON_CALL ? (
                <QuestionRow call={row.call} result={row.result} />
            ) : (
                <ToolRow call={row.call} result={row.result} running={running} />
            );
        case 'event':
            return <EventLine event={row.event} />;
        case 'note':
            return <NoteRow entry={row.entry} />;
        case 'script':
            return <ScriptRow entry={row.entry} />;
        case 'result':
            return <ResultBand entry={row.entry} output={outputOf(row.entry.output)} />;
        case 'cut':
            return <CutRow entry={row.entry} />;
    }
}
