import { z } from 'zod';
import { RunEvent } from './ticket.schema';

// The run log of a ticket's jobs: what an agent wrote, each tool it called and what came back,
// what happened inside the run (skills, milestones, checks, the session), a script's output and
// its exit code, and once per job the inputs it got and the prompt its agent got. The worker
// records it from the `claude` stream and the block it runs, masks every secret value before
// it leaves the machine (a secret input is sent as `{ secret: true }`, never its value) and
// sends entries in batches; Landed keeps them per job, up to a cap, and the ticket page's Run
// tab reads them live (`…/run-log/stream`, server-sent events) or page by page (`?after=`).

/** The longest text of one entry (an agent's message, a tool's result), in characters. */
export const MAX_RUN_LOG_TEXT_LENGTH = 64 * 1024;
/** The longest summary of a tool call's input (`npm test -- src/checkout`). */
export const MAX_RUN_LOG_SUMMARY_LENGTH = 500;
/** The longest tool input kept, as JSON text. */
export const MAX_RUN_LOG_INPUT_LENGTH = 8 * 1024;
/** How many entries one report of the worker carries. */
export const MAX_RUN_LOG_ENTRIES_PER_REPORT = 200;
/** How many entries Landed keeps of one job; then one `cut` note and no more. */
export const MAX_RUN_LOG_ENTRIES_PER_JOB = 5_000;
/** How many bytes of entries Landed keeps of one job; then one `cut` note and no more. */
export const MAX_RUN_LOG_BYTES_PER_JOB = 2 * 1024 * 1024;
/** The longest prompt kept of a job. */
export const MAX_RUN_LOG_PROMPT_LENGTH = 200_000;
/** The longest value of one input kept of a job. */
export const MAX_RUN_LOG_INPUT_VALUE_LENGTH = 32 * 1024;
/** How many entries one read answers with at most. */
export const MAX_RUN_LOG_PAGE = 500;
/** How long the worker keeps the full output of a command in its run folder, in days. */
export const RUN_LOG_FULL_OUTPUT_DAYS = 7;

const text = z.string().max(MAX_RUN_LOG_TEXT_LENGTH);
const at = z.iso.datetime();

/** The level of a note: plain, a warning or an error. */
export const RunLogLevel = z.enum(['info', 'warn', 'error']);
export type RunLogLevel = z.infer<typeof RunLogLevel>;

/** One entry of a job's run log. */
export const RunLogEntry = z.discriminatedUnion('kind', [
    z.object({
        /** A `claude` run of the job started: a new session, or one resumed. */
        kind: z.literal('start'),
        at,
        agentName: z.string().max(200),
        model: z.string().max(100).nullable(),
        session: z.enum(['new', 'resumed']),
        sessionId: z.string().max(200).nullable(),
    }),
    z.object({
        /** What the agent wrote (Markdown). */
        kind: z.literal('message'),
        at,
        text,
    }),
    z.object({
        /** A tool the agent called: its name, what it was called on, and its input. */
        kind: z.literal('toolCall'),
        at,
        /** The call's id in the stream, which its result names. */
        callId: z.string().max(200),
        tool: z.string().max(200),
        summary: z.string().max(MAX_RUN_LOG_SUMMARY_LENGTH),
        /** Its input as JSON text, cut to `MAX_RUN_LOG_INPUT_LENGTH`. */
        input: z.string().max(MAX_RUN_LOG_INPUT_LENGTH),
    }),
    z.object({
        /** What a tool call gave back, cut to `MAX_RUN_LOG_TEXT_LENGTH`. */
        kind: z.literal('toolResult'),
        at,
        callId: z.string().max(200),
        text,
        isError: z.boolean(),
        /** Whether the text was cut; `bytes` is then the size of the whole result. */
        truncated: z.boolean(),
        bytes: z.number().int().min(0),
    }),
    z.object({
        /** Something that happened inside the run, as the timeline shows it too. */
        kind: z.literal('event'),
        at,
        event: RunEvent,
    }),
    z.object({
        /** A plain line of the worker: the run is over, a permission was refused… */
        kind: z.literal('note'),
        at,
        level: RunLogLevel,
        text: z.string().max(4_000),
    }),
    z.object({
        /** A script ran (a script block, or a rule's or check's script): its output's tail. */
        kind: z.literal('script'),
        at,
        name: z.string().max(200),
        command: z.string().max(MAX_RUN_LOG_SUMMARY_LENGTH),
        /** Null when it did not exit by itself (timed out, stopped, could not start). */
        exitCode: z.number().int().nullable(),
        durationMs: z.number().int().min(0),
        stdout: text,
        stderr: text,
        /** Whether stdout or stderr was cut to its tail; their line counts are whole. */
        truncated: z.boolean(),
        stdoutLines: z.number().int().min(0),
        stderrLines: z.number().int().min(0),
    }),
    z.object({
        /** The run gave its answer: the output it picked (a key of the block's outputs). */
        kind: z.literal('result'),
        at,
        ok: z.boolean(),
        output: z.string().max(40).nullable(),
        costUsd: z.number().min(0).nullable(),
        turns: z.number().int().min(0).nullable(),
        message: z.string().max(4_000).nullable(),
    }),
    z.object({
        /** Landed stopped keeping this job's log: it reached its cap. Set by Landed only. */
        kind: z.literal('cut'),
        at,
        entries: z.number().int().min(0),
        bytes: z.number().int().min(0),
    }),
]);
export type RunLogEntry = z.infer<typeof RunLogEntry>;
export type RunLogEntryKind = RunLogEntry['kind'];

/**
 * One input of a job as the worker got it: its value (masked), or only that it is a secret
 * (whose value never leaves the worker).
 */
export const RunLogInput = z.object({
    /** The input's name: an agent's `@Block.field` reference, a block's input name. */
    name: z.string().max(300),
    secret: z.boolean(),
    /** Null for a secret. */
    value: z.json().nullable(),
    truncated: z.boolean().default(false),
});
export type RunLogInput = z.infer<typeof RunLogInput>;

/** What a job started with: its inputs, the secrets it reads (by name) and its agent's prompt. */
export const RunLogContext = z.object({
    inputs: z.array(RunLogInput).max(200),
    /** The worker secrets the job reads, by name; their values stay on the worker. */
    secrets: z.array(z.string().max(200)).max(200),
    /** The prompt the agent got in its first turn, masked; null for a block. */
    prompt: z.string().max(MAX_RUN_LOG_PROMPT_LENGTH).nullable(),
    /** The agent and its model, for the step's header; null for a block. */
    agentName: z.string().max(200).nullable().default(null),
    model: z.string().max(100).nullable().default(null),
});
export type RunLogContext = z.infer<typeof RunLogContext>;

/** `POST /api/worker-api/jobs/:jobId/run-log`: entries, and once the job's context. */
export const RunLogReport = z.object({
    context: RunLogContext.optional(),
    entries: z.array(RunLogEntry).max(MAX_RUN_LOG_ENTRIES_PER_REPORT).default([]),
});
export type RunLogReport = z.infer<typeof RunLogReport>;

/** One stored entry: its place in the ticket's log (the cursor), its job and block run. */
export const RunLogItem = z.object({
    /** Grows across the ticket's log: read on with `?after=<id>`. */
    id: z.number().int().positive(),
    jobId: z.uuid(),
    /** The block run of the ticket it belongs to (`NodeRunRecord.id`). */
    runId: z.uuid(),
    entry: RunLogEntry,
});
export type RunLogItem = z.infer<typeof RunLogItem>;

/**
 * `GET …/tickets/:number/run-log?after=<id>`: the next entries after the cursor, oldest first,
 * at most `MAX_RUN_LOG_PAGE`; `more` when there are others after them. `cursor` is the last id
 * read (the one given when there was nothing new). The server-sent events of `…/run-log/stream`
 * carry the same object in each `entries` event.
 */
export const RunLogPage = z.object({
    items: z.array(RunLogItem),
    cursor: z.number().int().min(0),
    more: z.boolean(),
});
export type RunLogPage = z.infer<typeof RunLogPage>;

/** `GET …/tickets/:number/run-log/jobs/:jobId`: what a job started with, and its log's size. */
export const RunLogJob = z.object({
    jobId: z.uuid(),
    runId: z.uuid(),
    /** Null until the worker reported it. */
    context: RunLogContext.nullable(),
    entries: z.number().int().min(0),
    bytes: z.number().int().min(0),
    cut: z.boolean(),
    updatedAt: z.iso.datetime().nullable(),
});
export type RunLogJob = z.infer<typeof RunLogJob>;

/** The run log's server-sent event names. */
export const RunLogStreamEvent = { Entries: 'entries', Ping: 'ping' } as const;

/** The UTF-8 size of a text, in bytes. */
export function utf8Length(text: string): number {
    let bytes = 0;
    for (let index = 0; index < text.length; index += 1) {
        const code = text.charCodeAt(index);
        if (code < 0x80) bytes += 1;
        else if (code < 0x800) bytes += 2;
        else if (code >= 0xd800 && code <= 0xdbff) {
            // A surrogate pair is one 4-byte character.
            bytes += 4;
            index += 1;
        } else bytes += 3;
    }
    return bytes;
}

/** The byte size an entry is counted with, against the job's cap. */
export const runLogEntrySize = (entry: RunLogEntry): number => utf8Length(JSON.stringify(entry));
