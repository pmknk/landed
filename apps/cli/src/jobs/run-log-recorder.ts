import {
    MAX_RUN_LOG_ENTRIES_PER_REPORT,
    MAX_RUN_LOG_INPUT_LENGTH,
    MAX_RUN_LOG_INPUT_VALUE_LENGTH,
    MAX_RUN_LOG_PROMPT_LENGTH,
    MAX_RUN_LOG_SUMMARY_LENGTH,
    MAX_RUN_LOG_TEXT_LENGTH,
    maskCredentials,
    RunLogContext,
    RunLogEntry,
    utf8Length,
    type RunLogInput,
    type WorkerJob,
} from '@landed/contracts';
import type { SecretMask } from '../shared/secret-mask';
import { WorkerApiError, WorkerApiFailure, type WorkerApiClient } from '../worker/api-client';

// A ticket job's run log (contracts `run/run-log.schema.ts`), recorded on the worker: each
// entry is masked here, before it leaves the machine (every secret value of the worker and its
// token, then anything that looks like a credential), its texts cut to their longest, and sent
// in batches every second or every 50 entries. Inputs whose value holds a secret are sent as
// `{ secret: true }`, without the value.

/** How often entries are sent, in milliseconds. */
const SEND_EVERY_MS = 1_000;
/** Entries waiting that make a send start at once. */
const SEND_AT_ENTRIES = 50;
/** The most bytes of entries one report carries. */
const MAX_REPORT_BYTES = 1024 * 1024;
/** The most entries kept while Landed cannot be reached; the oldest go first. */
const MAX_BUFFERED_ENTRIES = 5_000;

/** A text cut to its first `max` characters, with whether it was cut. */
export function cutText(text: string, max: number): { text: string; truncated: boolean } {
    return text.length > max
        ? { text: `${text.slice(0, max - 1)}…`, truncated: true }
        : { text, truncated: false };
}

/** The last lines of a text that fit in `max` characters, with whether lines were left out. */
export function tailOf(
    lines: readonly string[],
    max: number,
): { text: string; truncated: boolean } {
    let size = 0;
    let first = lines.length;
    while (first > 0) {
        const next = (lines[first - 1] ?? '').length + 1;
        if (size + next > max) break;
        size += next;
        first -= 1;
    }
    return { text: lines.slice(first).join('\n'), truncated: first > 0 };
}

/** Every string in a value, masked. */
function maskedValue<T>(value: T, mask: (text: string) => string): T {
    if (typeof value === 'string') return mask(value) as T;
    if (Array.isArray(value)) return value.map((item: unknown) => maskedValue(item, mask)) as T;
    if (typeof value === 'object' && value !== null) {
        return Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, maskedValue(item, mask)]),
        ) as T;
    }
    return value;
}

export class RunLogRecorder {
    private entries: RunLogEntry[] = [];
    private context: RunLogContext | null = null;
    private sending: Promise<void> | null = null;
    private timer: NodeJS.Timeout | null = null;
    private over = false;

    constructor(
        private readonly api: WorkerApiClient,
        private readonly jobId: string,
        private readonly secretMask: SecretMask,
    ) {}

    /** Whether a job keeps a run log: a ticket's jobs (not test runs, chats or scans). */
    static recordsFor(job: WorkerJob): boolean {
        return job.testRun === null && job.chat === null && job.kind !== 'chat';
    }

    start(): void {
        this.timer = setInterval(() => void this.flush(), SEND_EVERY_MS);
    }

    /** Masks a text as everything the log sends is. */
    mask(text: string): string {
        return maskCredentials(this.secretMask.mask(text));
    }

    /** Adds an entry, masked and with its texts cut; sent with the next batch. */
    record(entry: RunLogEntry): void {
        if (this.over) return;
        const parsed = RunLogEntry.safeParse(
            this.cut(maskedValue(entry, (text) => this.mask(text))),
        );
        if (!parsed.success) return;
        this.entries.push(parsed.data);
        if (this.entries.length > MAX_BUFFERED_ENTRIES) {
            this.entries.splice(0, this.entries.length - MAX_BUFFERED_ENTRIES);
        }
        if (this.entries.length >= SEND_AT_ENTRIES) void this.flush();
    }

    /**
     * What the job started with: its inputs (one whose value holds a secret goes as a secret,
     * without its value), the secrets it reads by name and its agent's prompt; sent once more
     * each time it is given again.
     */
    recordContext(input: {
        readonly inputs: Readonly<Record<string, unknown>>;
        readonly secrets: readonly string[];
        readonly prompt: string | null;
        readonly agentName?: string | null;
        readonly model?: string | null;
    }): void {
        const inputs: RunLogInput[] = Object.entries(input.inputs)
            .slice(0, 200)
            .map(([name, value]) => {
                const json = value === undefined ? null : JSON.stringify(value);
                if (json !== null && this.secretMask.mask(json) !== json) {
                    return { name, secret: true, value: null, truncated: false };
                }
                const masked = maskedValue(value ?? null, (text) => this.mask(text));
                const text = JSON.stringify(masked);
                if (text.length > MAX_RUN_LOG_INPUT_VALUE_LENGTH) {
                    const shown = typeof masked === 'string' ? masked : text;
                    return {
                        name,
                        secret: false,
                        value: cutText(shown, MAX_RUN_LOG_INPUT_VALUE_LENGTH).text,
                        truncated: true,
                    };
                }
                return {
                    name,
                    secret: false,
                    value: masked as RunLogInput['value'],
                    truncated: false,
                };
            });
        const context = RunLogContext.safeParse({
            inputs,
            secrets: [...new Set(input.secrets)].slice(0, 200),
            prompt:
                input.prompt === null
                    ? null
                    : cutText(this.mask(input.prompt), MAX_RUN_LOG_PROMPT_LENGTH).text,
            agentName: input.agentName ?? null,
            model: input.model ?? null,
        });
        if (context.success) this.context = context.data;
    }

    /** Sends what is waiting; one send at a time. */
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
        if (this.entries.length > 0 || this.context !== null) await this.flush();
    }

    /** The entry with each of its texts cut to its longest. */
    private cut(entry: RunLogEntry): RunLogEntry {
        switch (entry.kind) {
            case 'message':
                return { ...entry, text: cutText(entry.text, MAX_RUN_LOG_TEXT_LENGTH).text };
            case 'toolCall':
                return {
                    ...entry,
                    summary: cutText(entry.summary, MAX_RUN_LOG_SUMMARY_LENGTH).text,
                    input: cutText(entry.input, MAX_RUN_LOG_INPUT_LENGTH).text,
                };
            case 'toolResult': {
                const cut = cutText(entry.text, MAX_RUN_LOG_TEXT_LENGTH);
                return {
                    ...entry,
                    text: cut.text,
                    truncated: entry.truncated || cut.truncated,
                    bytes: Math.max(entry.bytes, utf8Length(entry.text)),
                };
            }
            case 'note':
                return { ...entry, text: cutText(entry.text, 4_000).text };
            case 'script':
                return {
                    ...entry,
                    command: cutText(entry.command, MAX_RUN_LOG_SUMMARY_LENGTH).text,
                };
            default:
                return entry;
        }
    }

    private async send(): Promise<void> {
        while (!this.over && (this.entries.length > 0 || this.context !== null)) {
            let bytes = 0;
            let count = 0;
            while (count < this.entries.length && count < MAX_RUN_LOG_ENTRIES_PER_REPORT) {
                const size = utf8Length(JSON.stringify(this.entries[count]));
                if (count > 0 && bytes + size > MAX_REPORT_BYTES) break;
                bytes += size;
                count += 1;
            }
            const batch = this.entries.slice(0, count);
            const context = this.context;
            try {
                await this.api.jobRunLog(
                    this.jobId,
                    { entries: batch, ...(context === null ? {} : { context }) },
                    AbortSignal.timeout(30_000),
                );
            } catch (error) {
                // A job no longer this worker's (or an API without run logs) stops the log; a
                // batch Landed refused is dropped; otherwise it waits for the next send.
                if (error instanceof WorkerApiError && error.failure === WorkerApiFailure.JobOver) {
                    this.over = true;
                    this.entries = [];
                    this.context = null;
                } else if (
                    error instanceof WorkerApiError &&
                    error.failure === WorkerApiFailure.Refused
                ) {
                    this.entries.splice(0, batch.length);
                    if (this.context === context) this.context = null;
                }
                return;
            }
            this.entries.splice(0, batch.length);
            if (this.context === context) this.context = null;
        }
    }
}
