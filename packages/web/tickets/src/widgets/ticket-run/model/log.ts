import type { RunEvent, RunLogEntry, RunLogItem } from '@landed/contracts';
import { dateTimeFormat } from '@landed/design-system';

type EntryOf<K extends RunLogEntry['kind']> = Extract<RunLogEntry, { kind: K }>;

/** One row of a step's log: an entry, or a tool call with the result that came back for it. */
export type LogRow =
    | { readonly type: 'start'; readonly id: number; readonly entry: EntryOf<'start'> }
    | { readonly type: 'message'; readonly id: number; readonly entry: EntryOf<'message'> }
    | {
          readonly type: 'tool';
          readonly id: number;
          readonly call: EntryOf<'toolCall'>;
          readonly result: EntryOf<'toolResult'> | null;
          /** The result's own entry id, which a link may name too. */
          readonly resultId: number | null;
      }
    | { readonly type: 'event'; readonly id: number; readonly event: RunEvent }
    | { readonly type: 'note'; readonly id: number; readonly entry: EntryOf<'note'> }
    | { readonly type: 'script'; readonly id: number; readonly entry: EntryOf<'script'> }
    | { readonly type: 'result'; readonly id: number; readonly entry: EntryOf<'result'> }
    | { readonly type: 'cut'; readonly id: number; readonly entry: EntryOf<'cut'> };

/** What the filter chips pick. */
export const LogFilter = {
    Messages: 'messages',
    Tools: 'tools',
    Events: 'events',
    Errors: 'errors',
} as const;
export type LogFilter = (typeof LogFilter)[keyof typeof LogFilter];
export const LOG_FILTERS: readonly LogFilter[] = Object.values(LogFilter);

/** The landed tools' prefix: `mcp__landed__ask_person`. */
const LANDED_TOOL = 'mcp__landed__';
/** A milestone's tool: its event says it better, so the call is not shown. */
const isMilestoneCall = (tool: string) => tool.startsWith(`${LANDED_TOOL}milestone_`);
/** The tool an agent asks a person with. */
export const ASK_PERSON_CALL = `${LANDED_TOOL}ask_person`;

/** The rows of the entries, in order: each tool call with its result, results not repeated. */
export function rowsOf(items: readonly RunLogItem[]): LogRow[] {
    const results = new Map<string, { id: number; entry: EntryOf<'toolResult'> }>();
    for (const { id, entry } of items) {
        if (entry.kind === 'toolResult') results.set(entry.callId, { id, entry });
    }
    const rows: LogRow[] = [];
    for (const { id, entry } of items) {
        switch (entry.kind) {
            case 'toolResult':
                break;
            case 'toolCall':
                if (isMilestoneCall(entry.tool)) break;
                rows.push({
                    type: 'tool',
                    id,
                    call: entry,
                    result: results.get(entry.callId)?.entry ?? null,
                    resultId: results.get(entry.callId)?.id ?? null,
                });
                break;
            case 'event':
                // A resumed session is said by its start; an empty note is a placeholder.
                if (entry.event.type === 'resumed') break;
                rows.push({ type: 'event', id, event: entry.event });
                break;
            case 'note':
                if (entry.text.trim() === '') break;
                rows.push({ type: 'note', id, entry });
                break;
            default:
                rows.push({ type: entry.kind, id, entry } as LogRow);
        }
    }
    // The session's start opens the step, ahead of what the worker loaded for it.
    const start = rows.findIndex(({ type }) => type === 'start');
    if (start > 0 && rows.slice(0, start).every(({ type }) => type === 'event')) {
        rows.unshift(...rows.splice(start, 1));
    }
    return rows;
}

/** Whether a row shows the entry with this id (a tool row its call's or its result's). */
export const rowHasEntry = (row: LogRow, entryId: number): boolean =>
    row.id === entryId || (row.type === 'tool' && row.resultId === entryId);

/** Whether a row tells of something that went wrong. */
export function isErrorRow(row: LogRow): boolean {
    switch (row.type) {
        case 'tool':
            return row.result?.isError === true;
        case 'event':
            return row.event.type === 'checkFailed' || row.event.type === 'resumeFallback';
        case 'note':
            return row.entry.level === 'error';
        case 'script':
            return row.entry.exitCode !== 0;
        case 'result':
            return !row.entry.ok;
        default:
            return false;
    }
}

/** The filter a row belongs to (errors are counted on top). */
export function filterOf(row: LogRow): LogFilter {
    switch (row.type) {
        case 'message':
            return LogFilter.Messages;
        case 'tool':
        case 'script':
            return LogFilter.Tools;
        default:
            return LogFilter.Events;
    }
}

/** Whether a row shows with the chosen filters (none chosen: every row). */
export function rowPasses(row: LogRow, filters: ReadonlySet<LogFilter>): boolean {
    if (filters.size === 0) return true;
    if (filters.has(LogFilter.Errors) && isErrorRow(row)) return true;
    return filters.has(filterOf(row));
}

/** The texts a search looks in. */
function textsOf(row: LogRow): string[] {
    switch (row.type) {
        case 'message':
            return [row.entry.text];
        case 'tool':
            return [row.call.tool, row.call.summary, row.result?.text ?? ''];
        case 'note':
            return [row.entry.text];
        case 'script':
            return [row.entry.name, row.entry.command, row.entry.stdout, row.entry.stderr];
        case 'result':
            return [row.entry.output ?? '', row.entry.message ?? ''];
        case 'event':
            return [JSON.stringify(row.event)];
        default:
            return [];
    }
}

/** Whether a row holds the search's words (case aside). */
export const rowMatches = (row: LogRow, search: string): boolean =>
    search.trim() === '' ||
    textsOf(row).some((text) => text.toLowerCase().includes(search.trim().toLowerCase()));

/** How many rows each filter has. */
export function countsOf(rows: readonly LogRow[]): Record<LogFilter, number> {
    const counts: Record<LogFilter, number> = { messages: 0, tools: 0, events: 0, errors: 0 };
    for (const row of rows) {
        if (row.type === 'start') continue;
        counts[filterOf(row)] += 1;
        if (isErrorRow(row)) counts.errors += 1;
    }
    return counts;
}

/** An entry's time as the log's left column shows it: `14:04:02`. */
export function clockOf(iso: string, locale: string): string {
    return dateTimeFormat(locale, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
    }).format(new Date(iso));
}

/** The time of a row. */
export function atOf(row: LogRow): string {
    switch (row.type) {
        case 'tool':
            return row.call.at;
        case 'event':
            return row.event.at;
        default:
            return row.entry.at;
    }
}

/** A tool call's input, read back from its JSON (empty when it was cut). */
export function inputOf(call: EntryOf<'toolCall'>): Record<string, unknown> {
    try {
        const value: unknown = JSON.parse(call.input);
        return typeof value === 'object' && value !== null && !Array.isArray(value)
            ? (value as Record<string, unknown>)
            : {};
    } catch {
        return {};
    }
}

/** The number of lines of a text (0 for an empty one). */
export const lineCount = (text: string): number =>
    text === '' ? 0 : text.replace(/\n$/, '').split('\n').length;
