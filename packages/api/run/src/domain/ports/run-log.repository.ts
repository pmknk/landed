import type { RunLogContext, RunLogEntry, RunLogItem, RunLogJob } from '@landed/contracts';

/** The job a run log's entries belong to. */
export interface RunLogOwner {
    readonly jobId: string;
    readonly workspaceId: string;
    readonly ticketId: string;
    /** The block run of the ticket the job runs. */
    readonly runId: string;
}

/** What one append kept. */
export interface RunLogAppended {
    /** How many entries were kept (a `cut` note counts too). */
    readonly added: number;
    /** Whether the job's log is at its cap now. */
    readonly cut: boolean;
}

/** Which entries a search keeps; every one when a field is absent. */
export interface RunLogSearch {
    /** Only these block runs' entries. */
    readonly runIds?: readonly string[];
    /** Only one kind of entry, or only what went wrong. */
    readonly filter?: 'messages' | 'tools' | 'events' | 'errors';
    /** Only entries whose text holds these words (case aside). */
    readonly query?: string;
}

/** Stores the jobs' run logs (contracts `run/run-log.schema.ts`). */
export interface RunLogRepository {
    /**
     * Keeps the job's context (when given) and appends its entries in order, up to the job's
     * caps: the first entry over a cap is replaced with one `cut` note and the rest are dropped.
     * Appends to one ticket's log take turns, so a reader's cursor never skips an entry.
     */
    append(
        owner: RunLogOwner,
        report: { readonly context?: RunLogContext; readonly entries: readonly RunLogEntry[] },
        now: Date,
    ): Promise<RunLogAppended>;

    /**
     * The ticket's entries after `after`, oldest first, at most `limit`; `more` when others
     * follow; `lastId` the last id read (an entry this version cannot read is left out).
     */
    page(
        ticketId: string,
        after: number,
        limit: number,
    ): Promise<{ items: RunLogItem[]; more: boolean; lastId: number | null }>;

    /**
     * Like `page`, keeping only the entries the search picks; `more` when others it picks
     * follow, and `total` how many it picks in all (after the cursor too).
     */
    search(
        ticketId: string,
        search: RunLogSearch,
        after: number,
        limit: number,
    ): Promise<{ items: RunLogItem[]; more: boolean; lastId: number | null; total: number }>;

    /** One entry of the ticket's log by its id; null when it has none or cannot read it. */
    entry(ticketId: string, id: number): Promise<RunLogItem | null>;

    /** What the job started with and its log's size; null when it has no log yet. */
    job(ticketId: string, jobId: string): Promise<RunLogJob | null>;
}
