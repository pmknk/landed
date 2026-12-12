import { z } from 'zod';
import { ClaudeAuthMode } from '../worker/worker.schema';
import { TicketStatus } from './ticket.schema';

// Usage: what Claude spent on the workspace's workers. Every job that runs `claude` (a ticket's
// agent, an agent or skill test run, "Help me write", an "Ask AI" message) reports its tokens and
// cost when it finishes or fails, and its tokens and cost so far in its progress while it runs.
// The worker prices each answer Claude gives from its `usage` with the price table in
// `claude-prices.ts` (API list prices), so a run stopped before its end still has a cost and a
// resumed session is not counted twice; Claude Code's own `total_cost_usd` is kept beside it as a
// cross-check, and is the cost only for a model the table does not know (`priced:
// 'claude-code'`). The cost is API-equivalent: on a Claude subscription login nobody pays per
// token. A job that ends without the worker's report (lost, stopped) is kept from the usage it
// last reported while running, marked `partial`. Landed keeps one usage record per job.
//
//   GET /api/workspaces/:workspaceId/usage?range=&projectId=&workerId=&personId=&tz=
//                                                → 200 UsageSummary
//   GET /api/workspaces/:workspaceId/usage/live?projectId=&workerId=&personId=
//                                                → 200 UsageLive (the last hour, runs going now)
//   GET /api/workspaces/:workspaceId/usage/export.csv?(as the summary)
//                                                → 200 text/csv, one line per usage record
//
// Any member of the workspace reads its usage; to anyone else it is `404` `WorkspaceNotFound`.
// "Ask AI" conversations are private: usage shows only what each person's messages cost and
// how many there were, never a conversation's title or text.

const tokenCount = z.number().int().min(0).max(1e12);

/** The four kinds of token Claude Code counts. */
export const ClaudeTokens = z.object({
    /** New input: prompts, files and tool results. */
    inputTokens: tokenCount,
    /** What Claude wrote. */
    outputTokens: tokenCount,
    /** Context saved to the prompt cache for later turns. */
    cacheWriteTokens: tokenCount,
    /** Earlier context read back from the prompt cache. */
    cacheReadTokens: tokenCount,
});
export type ClaudeTokens = z.infer<typeof ClaudeTokens>;

/**
 * Where a cost comes from: Landed's price table, or Claude Code's own number for a model the
 * table does not know (also when only part of the job's models were unknown).
 */
export const UsagePricing = z.enum(['table', 'claude-code']);
export type UsagePricing = z.infer<typeof UsagePricing>;

/** One model's share of a job: its tokens and what they cost. */
export const ClaudeModelUsage = ClaudeTokens.extend({
    model: z.string().min(1).max(200),
    costUsd: z.number().min(0).max(100_000).nullable().default(null),
});
export type ClaudeModelUsage = z.infer<typeof ClaudeModelUsage>;

/**
 * What a job's `claude` runs used, added up over every run of the job (a resumed session, a
 * check sent back): the totals, and each model's share when Claude Code reported it.
 */
export const ClaudeUsage = ClaudeTokens.extend({
    models: z.array(ClaudeModelUsage).max(20).default([]),
    /** What Claude Code said the runs cost (`total_cost_usd`, added up): a cross-check only. */
    claudeCodeCostUsd: z.number().min(0).max(100_000).nullable().default(null),
    /** Where the job's cost comes from; null when nothing was priced. */
    priced: UsagePricing.nullable().default(null),
    authMode: ClaudeAuthMode.default('unknown'),
});
export type ClaudeUsage = z.infer<typeof ClaudeUsage>;

/**
 * A running job's usage so far, sent with its progress: the tokens of each answer Claude has
 * given, the turns, the model, and their cost from the price table (null while nothing could be
 * priced). A job that ends without the worker's report is recorded from the last of these.
 */
export const JobLiveUsage = ClaudeTokens.extend({
    turns: z.number().int().min(0).max(100_000),
    model: z.string().max(200).nullable().default(null),
    costUsd: z.number().min(0).max(100_000).nullable().default(null),
    /** Each model's share so far. */
    models: z.array(ClaudeModelUsage).max(20).default([]),
    priced: UsagePricing.nullable().default(null),
    authMode: ClaudeAuthMode.default('unknown'),
});
export type JobLiveUsage = z.infer<typeof JobLiveUsage>;

/** What a usage record was spent on. */
export const UsageKind = z.enum(['ticketRun', 'testRun', 'askAi', 'helpWrite', 'other']);
export type UsageKind = z.infer<typeof UsageKind>;

/** The period the page shows: today by hour, or the last 7, 30 or 90 days by day. */
export const UsageRange = z.enum(['today', '7d', '30d', '90d']);
export type UsageRange = z.infer<typeof UsageRange>;

/** How many days each range covers, today included. */
export const USAGE_RANGE_DAYS: Readonly<Record<UsageRange, number>> = {
    today: 1,
    '7d': 7,
    '30d': 30,
    '90d': 90,
};

/** The query of the summary and the export: the period, the filters, the reader's time zone. */
export const UsageQuery = z.object({
    range: UsageRange.default('30d'),
    projectId: z.uuid().optional(),
    workerId: z.uuid().optional(),
    personId: z.uuid().optional(),
    /** An IANA time zone (`Europe/Warsaw`) days and hours are counted in; UTC when absent. */
    tz: z.string().max(64).optional(),
});
export type UsageQuery = z.infer<typeof UsageQuery>;

/** The query of the live view: the same filters, no period. */
export const UsageLiveQuery = UsageQuery.pick({ projectId: true, workerId: true, personId: true });
export type UsageLiveQuery = z.infer<typeof UsageLiveQuery>;

/** What the chart can show. */
export const UsageMetric = z.enum(['spend', 'tokens', 'runs']);
export type UsageMetric = z.infer<typeof UsageMetric>;

/** How the chart's areas are split. */
export const UsageSplit = z.enum(['model', 'kind', 'project']);
export type UsageSplit = z.infer<typeof UsageSplit>;

/** Spend, tokens and runs of one bucket or one group. Tokens are null when none is known. */
export const UsageAmounts = z.object({
    spendUsd: z.number().min(0),
    tokens: z.number().min(0).nullable(),
    runs: z.number().int().min(0),
});
export type UsageAmounts = z.infer<typeof UsageAmounts>;

/**
 * One area of the chart: a model family (`opus`, `sonnet`, `haiku`, or the model as Claude Code
 * named it), a kind (`UsageKind`, named by the web) or a project (its id, or `other` for work
 * outside a project and the projects past the third). A run that used several models counts
 * each model's cost and tokens under it, and the run under its main model.
 */
export const UsageSeries = z.object({
    key: z.string(),
    label: z.string(),
    /**
     * Its colour: the entity's place in the fixed order (0–3), or -1 for a neutral grey ("Other"
     * and what is past the fourth). It is the same whatever the filter.
     */
    slot: z.number().int().min(-1).max(3),
    totals: UsageAmounts,
    /** One value per bucket. */
    points: z.array(UsageAmounts),
});
export type UsageSeries = z.infer<typeof UsageSeries>;

/** One headline number and its value over the period before, of equal length. */
export const UsageKpi = z.object({
    value: z.number().nullable(),
    previous: z.number().nullable(),
    /** One value per bucket, for the sparkline. */
    spark: z.array(z.number()),
});
export type UsageKpi = z.infer<typeof UsageKpi>;

export const UsageProjectRow = z.object({
    /** Null for work outside a project (an "Ask AI" message without one, a test run). */
    projectId: z.uuid().nullable(),
    name: z.string(),
    key: z.string().nullable(),
    tokens: z.number().min(0).nullable(),
    spendUsd: z.number().min(0),
    runs: z.number().int().min(0),
});
export type UsageProjectRow = z.infer<typeof UsageProjectRow>;

/**
 * A row of "By agent": an agent of ticket runs (by name), or one row each for "Ask AI", test
 * runs and "Help me write". `model` is the model most of its spend went to; `people` counts
 * the people of an "Ask AI" row.
 */
export const UsageAgentRow = z.object({
    kind: UsageKind,
    agentName: z.string().nullable(),
    model: z.string().nullable(),
    runs: z.number().int().min(0),
    tokens: z.number().min(0).nullable(),
    spendUsd: z.number().min(0),
    people: z.number().int().min(0),
    /** Its runs recorded from their last progress, the worker's report missing. */
    partialRuns: z.number().int().min(0).default(0),
});
export type UsageAgentRow = z.infer<typeof UsageAgentRow>;

/** What one person's "Ask AI" messages cost: the count and the spend, never their content. */
export const UsageAskAiPerson = z.object({
    personId: z.uuid(),
    name: z.string(),
    runs: z.number().int().min(0),
    tokens: z.number().min(0).nullable(),
    spendUsd: z.number().min(0),
});
export type UsageAskAiPerson = z.infer<typeof UsageAskAiPerson>;

export const UsageTicketRow = z.object({
    ticketId: z.uuid(),
    projectId: z.uuid(),
    projectName: z.string(),
    number: z.number().int().positive(),
    key: z.string(),
    title: z.string(),
    status: TicketStatus,
    runs: z.number().int().min(0),
    tokens: z.number().min(0).nullable(),
    spendUsd: z.number().min(0),
    partialRuns: z.number().int().min(0).default(0),
});
export type UsageTicketRow = z.infer<typeof UsageTicketRow>;

/** A choice of a filter. */
export const UsageFilterOption = z.object({ id: z.uuid(), name: z.string() });
export type UsageFilterOption = z.infer<typeof UsageFilterOption>;

/** `GET /api/workspaces/:workspaceId/usage`. */
export const UsageSummary = z.object({
    range: UsageRange,
    bucket: z.enum(['hour', 'day']),
    /** The time zone days and hours are counted in. */
    timeZone: z.string(),
    /** The start of each bucket, oldest first; the last one is going on now. */
    buckets: z.array(z.iso.datetime()),
    /** The end of the period: now. */
    until: z.iso.datetime(),
    /**
     * Since when tokens are recorded (older records carry a cost only): the first record with
     * tokens, null when none has them. `unknownTokenRuns` counts the period's runs without.
     */
    tokensSince: z.iso.datetime().nullable(),
    unknownTokenRuns: z.number().int().min(0),
    kpis: z.object({
        spendUsd: UsageKpi,
        tokens: UsageKpi,
        /** The share of the period's tokens read from the cache, 0–1; null without tokens. */
        cacheReadShare: z.number().min(0).max(1).nullable(),
        runs: UsageKpi,
        turns: z.number().int().min(0),
        /**
         * What the tickets that reached Done in the period cost, divided by their count (their
         * spend over their whole life, under the filters); null when none did.
         */
        perFinishedTicketUsd: UsageKpi,
        finishedTickets: z.number().int().min(0),
    }),
    splits: z.object({
        model: z.array(UsageSeries),
        kind: z.array(UsageSeries),
        project: z.array(UsageSeries),
    }),
    tokens: ClaudeTokens.nullable(),
    /**
     * How the period's cost was worked out: the date of the price table, the runs recorded
     * from their last progress (`partial`), those on a subscription login or an API key, and
     * those priced with Claude Code's number for want of a price.
     */
    costBasis: z.object({
        pricesAsOf: z.string(),
        partialRuns: z.number().int().min(0),
        subscriptionRuns: z.number().int().min(0),
        apiKeyRuns: z.number().int().min(0),
        claudeCodePricedRuns: z.number().int().min(0),
    }),
    /** Spend by weekday (Monday first) and hour, `[7][24]`. */
    heatmap: z.array(z.array(z.number().min(0))),
    byProject: z.array(UsageProjectRow),
    byAgent: z.array(UsageAgentRow),
    askAiByPerson: z.array(UsageAskAiPerson),
    topTickets: z.array(UsageTicketRow),
    filters: z.object({
        projects: z.array(UsageFilterOption),
        workers: z.array(UsageFilterOption),
        people: z.array(UsageFilterOption),
    }),
});
export type UsageSummary = z.infer<typeof UsageSummary>;

/** A run going on now. An "Ask AI" message shows whose it is, never its conversation. */
export const UsageRunningRun = z.object({
    jobId: z.uuid(),
    kind: UsageKind,
    /** Its ticket, for a ticket run; null otherwise. */
    ticket: z
        .object({
            projectId: z.uuid(),
            number: z.number().int().positive(),
            key: z.string(),
            title: z.string(),
        })
        .nullable(),
    /** The agent's or the block's name; null for "Ask AI" and "Help me write". */
    agentName: z.string().nullable(),
    /** The person whose run it is, where known. */
    personName: z.string().nullable(),
    model: z.string().nullable(),
    workerName: z.string().nullable(),
    startedAt: z.iso.datetime(),
    /** The tokens so far; null until the worker reported any. */
    tokens: z.number().min(0).nullable(),
    turns: z.number().int().min(0).nullable(),
    /** The cost so far, priced from its tokens; null until anything could be priced. */
    costUsd: z.number().min(0).nullable(),
    authMode: ClaudeAuthMode.nullable().default(null),
});
export type UsageRunningRun = z.infer<typeof UsageRunningRun>;

/** `GET /api/workspaces/:workspaceId/usage/live`. */
export const UsageLive = z.object({
    now: z.iso.datetime(),
    /** Spend of the runs that ended in each of the last 60 minutes, oldest first. */
    minutes: z.array(z.number().min(0)).length(60),
    lastHourSpendUsd: z.number().min(0),
    lastHourRuns: z.number().int().min(0),
    running: z.array(UsageRunningRun),
});
export type UsageLive = z.infer<typeof UsageLive>;
