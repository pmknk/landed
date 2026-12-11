import {
    RunEvent,
    type JobLiveUsage,
    type TicketWorkspaceReport,
    MAX_JOB_LOG_LINE_LENGTH,
    MAX_JOB_LOG_LINES_PER_REPORT,
    MAX_JOB_STATUS_LINE_LENGTH,
} from '@landed/contracts';
import type { SecretMask } from '../shared/secret-mask';
import { WorkerApiError, WorkerApiFailure, type WorkerApiClient } from '../worker/api-client';

/** How often buffered log lines are sent, in milliseconds. */
const FLUSH_EVERY_MS = 2_000;
/** How many run events one report carries. */
const MAX_EVENTS_PER_REPORT = 100;
/** The most lines kept while Landed cannot be reached; the oldest go first. */
const MAX_BUFFERED_LINES = 10_000;

/**
 * A job's log: lines and the status line, masked, sent in batches every two seconds (a report
 * also counts as a heartbeat). Lines wait in a buffer while Landed cannot be reached.
 */
export class JobReporter {
    private lines: string[] = [];
    private events: RunEvent[] = [];
    private statusLine: string | null = null;
    private statusChanged = false;
    private liveUsage: JobLiveUsage | null = null;
    private usageChanged = false;
    private workspaceReport: TicketWorkspaceReport | null = null;
    private sending: Promise<void> | null = null;
    private timer: NodeJS.Timeout | null = null;
    private over = false;

    constructor(
        private readonly api: WorkerApiClient,
        private readonly jobId: string,
        private readonly mask: SecretMask,
        private readonly label: string,
    ) {}

    start(): void {
        this.timer = setInterval(() => void this.flush(), FLUSH_EVERY_MS);
    }

    /** Adds log lines (a text may hold several), masked and cut to the longest kept. */
    log(text: string): void {
        for (const raw of this.mask.mask(text).split(/\r?\n/)) {
            const line = raw.replace(/\s+$/, '').slice(0, MAX_JOB_LOG_LINE_LENGTH);
            this.lines.push(line);
            console.log(`  [${this.label}] ${line}`);
        }
        if (this.lines.length > MAX_BUFFERED_LINES) {
            this.lines.splice(0, this.lines.length - MAX_BUFFERED_LINES);
        }
    }

    /**
     * A debug line: printed on this worker's console only when `LANDED_DEBUG` is set, never
     * sent to Landed.
     */
    debug(text: string): void {
        if (!process.env['LANDED_DEBUG']) return;
        console.log(`  [${this.label}] (debug) ${this.mask.mask(text)}`);
    }

    /** Adds what happened inside the run (a milestone, a check), masked; sent with the lines. */
    event(event: RunEvent): void {
        const masked = RunEvent.safeParse(JSON.parse(this.mask.mask(JSON.stringify(event))));
        if (masked.success) this.events.push(masked.data);
    }

    /** Sets the status line the ticket page shows. */
    status(text: string): void {
        const line = this.mask.mask(text).replace(/\s+/g, ' ').trim();
        const cut =
            line.length > MAX_JOB_STATUS_LINE_LENGTH
                ? `${line.slice(0, MAX_JOB_STATUS_LINE_LENGTH - 1)}…`
                : line;
        if (cut === this.statusLine) return;
        this.statusLine = cut;
        this.statusChanged = true;
    }

    /** Sets the job's usage so far (tokens, turns, model), sent with the next report. */
    usage(usage: JobLiveUsage): void {
        this.liveUsage = usage;
        this.usageChanged = true;
    }

    /** Tells Landed where the ticket's folder and worktrees are, with the next report. */
    workspace(report: TicketWorkspaceReport): void {
        this.workspaceReport = report;
    }

    /** Sends what is buffered; one send at a time. */
    flush(): Promise<void> {
        if (this.sending !== null) return this.sending;
        this.sending = this.send().finally(() => {
            this.sending = null;
        });
        return this.sending;
    }

    /** Stops the timer and sends the rest. */
    async stop(): Promise<void> {
        if (this.timer !== null) clearInterval(this.timer);
        this.timer = null;
        await this.flush();
        if (this.pending()) {
            await this.flush();
        }
    }

    private pending(): boolean {
        return (
            this.lines.length > 0 ||
            this.events.length > 0 ||
            this.statusChanged ||
            this.usageChanged ||
            this.workspaceReport !== null
        );
    }

    private async send(): Promise<void> {
        while (!this.over && this.pending()) {
            const batch = this.lines.slice(0, MAX_JOB_LOG_LINES_PER_REPORT);
            const events = this.events.slice(0, MAX_EVENTS_PER_REPORT);
            const statusChanged = this.statusChanged;
            const usage = this.usageChanged ? this.liveUsage : null;
            this.usageChanged = false;
            const workspace = this.workspaceReport;
            this.workspaceReport = null;
            try {
                await this.api.jobProgress(
                    this.jobId,
                    {
                        lines: batch,
                        events,
                        ...(statusChanged ? { statusLine: this.statusLine } : {}),
                        ...(usage !== null ? { usage } : {}),
                        ...(workspace !== null ? { workspace } : {}),
                    },
                    AbortSignal.timeout(30_000),
                );
            } catch (error) {
                if (error instanceof WorkerApiError && error.failure === WorkerApiFailure.JobOver) {
                    this.over = true;
                    this.lines = [];
                    this.events = [];
                } else {
                    if (usage !== null && !this.usageChanged) this.usageChanged = true;
                    if (workspace !== null && this.workspaceReport === null) {
                        this.workspaceReport = workspace;
                    }
                }
                return;
            }
            this.lines.splice(0, batch.length);
            this.events.splice(0, events.length);
            if (statusChanged) this.statusChanged = false;
        }
    }
}
