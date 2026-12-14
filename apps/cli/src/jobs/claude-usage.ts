import {
    claudePriceOf,
    costOfTokens,
    normalModelId,
    type ClaudeAuthMode,
    type ClaudeModelUsage,
    type ClaudePrice,
    type ClaudeTokens,
    type ClaudeUsage,
    type JobLiveUsage,
    type UsagePricing,
} from '@landed/contracts';

// Counts and prices what a job's `claude` runs use, from the messages Claude Code prints
// (stream-json, or the one JSON result of `--output-format json`). Each assistant message's
// `usage` (once per message id: Claude Code repeats a message per content block) is priced with
// the price table for the message's model as it comes, so a run's cost is known while it goes,
// survives a run stopped before its `result`, and never includes a resumed session's earlier
// runs. When a run that started a new session ends, what its `modelUsage` counts beyond the
// messages (a subagent's turns, which the stream may not show) is added and priced too; for a
// resumed session that is skipped, since Claude Code may count the earlier runs there.
// With `--include-partial-messages` the raw stream events come too: `message_start` (the
// message's id, model and prompt usage) and `message_delta` (its final `output_tokens`; the
// `assistant` messages carry only what was known when each content block ended). All of them
// update the one answer per message id, each count kept at its largest, so nothing is counted
// twice. `modelUsage` names a model as the provider does (Bedrock
// `us.anthropic.claude-sonnet-4-5-20250929-v1:0` while the messages say
// `claude-sonnet-4-5-20250929`): it is matched to the messages' model by `normalModelId`.
// Claude Code's `total_cost_usd` is only a cross-check (`claudeCodeCostUsd`, and a warning when
// it is more than 20% off for a new session), and the cost of a model the table does not know.
// Runs of one job (a resumed session, a check sent back) add up.

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
const count = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
const money = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

/** How far Claude Code's cost of a new session may be from ours before the log says so. */
const CROSS_CHECK_TOLERANCE = 0.2;
/** Below this, a difference in USD is noise. */
const CROSS_CHECK_MIN_USD = 0.01;

const ZERO: ClaudeTokens = {
    inputTokens: 0,
    outputTokens: 0,
    cacheWriteTokens: 0,
    cacheReadTokens: 0,
};

const add = (a: ClaudeTokens, b: ClaudeTokens): ClaudeTokens => ({
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
});

/** What `more` has beyond `base`, kind by kind (never below zero). */
const beyond = (more: ClaudeTokens, base: ClaudeTokens): ClaudeTokens => ({
    inputTokens: Math.max(0, more.inputTokens - base.inputTokens),
    outputTokens: Math.max(0, more.outputTokens - base.outputTokens),
    cacheWriteTokens: Math.max(0, more.cacheWriteTokens - base.cacheWriteTokens),
    cacheReadTokens: Math.max(0, more.cacheReadTokens - base.cacheReadTokens),
});

const total = (tokens: ClaudeTokens): number =>
    tokens.inputTokens + tokens.outputTokens + tokens.cacheWriteTokens + tokens.cacheReadTokens;

const round = (usd: number): number => Math.round(usd * 1_000_000) / 1_000_000;

/** One answer of a run: its model, tokens and, from the table, cost (null: unknown model). */
interface Answer {
    readonly model: string;
    readonly tokens: ClaudeTokens;
    /** The tokens with what prices them beyond (1-hour cache writes, speed). */
    readonly usage: ClaudeTokens & { write1h: number; speed: string | null };
    readonly costUsd: number | null;
}

/** The API's `usage` object (snake case) as tokens, with what prices it beyond them. */
function tokensOfUsage(
    usage: unknown,
): (ClaudeTokens & { write1h: number; speed: string | null }) | null {
    if (!isRecord(usage)) return null;
    const cache = usage['cache_creation'];
    return {
        inputTokens: count(usage['input_tokens']),
        outputTokens: count(usage['output_tokens']),
        cacheWriteTokens: count(usage['cache_creation_input_tokens']),
        cacheReadTokens: count(usage['cache_read_input_tokens']),
        write1h: isRecord(cache) ? count(cache['ephemeral_1h_input_tokens']) : 0,
        speed: typeof usage['speed'] === 'string' ? usage['speed'] : null,
    };
}

/** A price without its long-prompt tier, for tokens added up over many requests. */
const flatPrice = (price: ClaudePrice): ClaudePrice => ({
    input: price.input,
    output: price.output,
    cacheWrite5m: price.cacheWrite5m,
    cacheWrite1h: price.cacheWrite1h,
    cacheRead: price.cacheRead,
});

/** One model's line of Claude Code's `modelUsage`: tokens and Claude Code's cost. */
interface ReportedModel {
    readonly tokens: ClaudeTokens;
    readonly costUsd: number | null;
}

/** Claude Code's `modelUsage` (camel case, per model). */
function modelUsageOf(modelUsage: unknown): Map<string, ReportedModel> {
    const models = new Map<string, ReportedModel>();
    if (!isRecord(modelUsage)) return models;
    for (const [model, entry] of Object.entries(modelUsage)) {
        if (!isRecord(entry) || model === '' || models.size >= 20) continue;
        models.set(model.slice(0, 200), {
            tokens: {
                inputTokens: count(entry['inputTokens']),
                outputTokens: count(entry['outputTokens']),
                cacheWriteTokens: count(entry['cacheCreationInputTokens']),
                cacheReadTokens: count(entry['cacheReadInputTokens']),
            },
            costUsd: money(entry['costUSD']),
        });
    }
    return models;
}

/** A model's share of the job so far. */
interface ModelShare {
    readonly tokens: ClaudeTokens;
    /** From the table; null when nothing of it could be priced. */
    readonly costUsd: number | null;
    /** Whether any of it is priced by Claude Code (or not at all), for want of a price. */
    readonly claudeCode: boolean;
}

const addCost = (a: number | null, b: number | null): number | null =>
    a === null && b === null ? null : (a ?? 0) + (b ?? 0);

/** Adds a model's share to `into`. */
function addShare(into: Map<string, ModelShare>, model: string, share: ModelShare): void {
    const known = into.get(model);
    into.set(model, {
        tokens: add(known?.tokens ?? ZERO, share.tokens),
        costUsd: addCost(known?.costUsd ?? null, share.costUsd),
        claudeCode: (known?.claudeCode ?? false) || share.claudeCode,
    });
}

/** The model most of the job went to: the most cost, else the most output. */
function mainModel(models: readonly ClaudeModelUsage[]): string | null {
    let best: ClaudeModelUsage | null = null;
    for (const entry of models) {
        if (
            best === null ||
            (entry.costUsd ?? 0) > (best.costUsd ?? 0) ||
            ((entry.costUsd ?? 0) === (best.costUsd ?? 0) && entry.outputTokens > best.outputTokens)
        ) {
            best = entry;
        }
    }
    return best?.model ?? null;
}

export interface ClaudeUsageMeterOptions {
    /** Told the usage so far each time it changes. */
    readonly onChange?: (usage: JobLiveUsage) => void;
    /** A line for the job's log (the cross-check's warning). */
    readonly warn?: (line: string) => void;
    readonly authMode?: ClaudeAuthMode;
}

export class ClaudeUsageMeter {
    /** The runs that are over, per model. */
    private done = new Map<string, ModelShare>();
    private doneTurns = 0;
    private claudeCodeCost: number | null = null;
    /** The run going on: its answers so far, by message id (a message repeats). */
    private current = new Map<string, Answer>();
    private currentTurns = 0;
    private currentResumed = false;
    /** The id of the message each thread of the run is streaming ('' the main one). */
    private streaming = new Map<string, string>();
    private model: string | null = null;
    private seen = false;

    constructor(private readonly options: ClaudeUsageMeterOptions = {}) {}

    /**
     * A new `claude` run of the job starts; `resumed` when it resumes a session (`--resume`). A
     * run before it that never printed its result ends here with what its answers used.
     */
    startRun(resumed: boolean): void {
        this.endRun(null);
        this.currentResumed = resumed;
    }

    /** One message of a run, as parsed JSON. */
    message(message: unknown): void {
        if (!isRecord(message)) return;
        if (message['type'] === 'system' && message['subtype'] === 'init') {
            if (typeof message['model'] === 'string') this.model = message['model'];
            return;
        }
        if (message['type'] === 'stream_event') {
            this.streamEvent(message);
            return;
        }
        if (message['type'] === 'assistant') {
            const inner = message['message'];
            if (!isRecord(inner)) return;
            const id = typeof inner['id'] === 'string' ? inner['id'] : `#${this.current.size}`;
            this.answer(id, inner['model'], inner['usage'], message['parent_tool_use_id'] == null);
            return;
        }
        if (message['type'] === 'result') {
            this.endRun(message);
            this.seen = true;
            this.changed();
        }
    }

    /**
     * A raw stream event (`--include-partial-messages`): `message_start` opens an answer,
     * `message_delta` brings its final usage (no id: it belongs to the last message started in
     * the same thread of the run).
     */
    private streamEvent(message: Json): void {
        const event = message['event'];
        if (!isRecord(event)) return;
        const thread =
            typeof message['parent_tool_use_id'] === 'string' ? message['parent_tool_use_id'] : '';
        const main = thread === '';
        if (event['type'] === 'message_start') {
            const inner = event['message'];
            if (!isRecord(inner) || typeof inner['id'] !== 'string') return;
            this.streaming.set(thread, inner['id']);
            this.answer(inner['id'], inner['model'], inner['usage'], main);
        } else if (event['type'] === 'message_delta') {
            const id = this.streaming.get(thread);
            if (id === undefined) return;
            this.answer(id, null, event['usage'], main);
        }
    }

    /**
     * What one message (by id) used: each count at the largest any of its messages or events
     * said, so a message seen several times counts once, with its final output.
     */
    private answer(id: string, rawModel: unknown, rawUsage: unknown, main: boolean): void {
        const known = this.current.get(id);
        if (known === undefined) this.currentTurns += 1;
        const named =
            typeof rawModel === 'string' && rawModel !== '' && !rawModel.startsWith('<')
                ? rawModel
                : null;
        // A subagent's answer names its own model; the run's model stays the main one.
        if (named !== null && main) this.model = named;
        const model = known?.model ?? named ?? this.model ?? 'unknown';
        const usage = tokensOfUsage(rawUsage);
        const before = known?.usage ?? { ...ZERO, write1h: 0, speed: null };
        const merged = {
            inputTokens: Math.max(before.inputTokens, usage?.inputTokens ?? 0),
            outputTokens: Math.max(before.outputTokens, usage?.outputTokens ?? 0),
            cacheWriteTokens: Math.max(before.cacheWriteTokens, usage?.cacheWriteTokens ?? 0),
            cacheReadTokens: Math.max(before.cacheReadTokens, usage?.cacheReadTokens ?? 0),
            write1h: Math.max(before.write1h, usage?.write1h ?? 0),
            speed: usage?.speed ?? before.speed,
        };
        const price = claudePriceOf(model);
        this.current.set(id, {
            model,
            usage: merged,
            tokens: {
                inputTokens: merged.inputTokens,
                outputTokens: merged.outputTokens,
                cacheWriteTokens: merged.cacheWriteTokens,
                cacheReadTokens: merged.cacheReadTokens,
            },
            costUsd:
                price === null
                    ? null
                    : costOfTokens(price, { ...merged, cacheWrite1hTokens: merged.write1h }),
        });
        this.seen = true;
        this.changed();
    }

    /**
     * Ends the run going on: its answers go to the job's models; with its `result`, what
     * `modelUsage` counts beyond them (a new session only) and Claude Code's cost for models
     * the table does not know.
     */
    private endRun(result: Json | null): void {
        if (result === null && this.current.size === 0) return;
        const resumed = this.currentResumed;
        const run = new Map<string, ModelShare>();
        for (const answer of this.current.values()) {
            addShare(run, answer.model, { ...answer, claudeCode: false });
        }
        if (result !== null) {
            const claudeCodeCost = money(result['total_cost_usd']);
            const reported = modelUsageOf(result['modelUsage']);
            if (reported.size === 0 && run.size === 0) {
                // No answers and no `modelUsage` (`--output-format json` of an older Claude
                // Code): the result's own `usage` counts for the run's model.
                const usage = tokensOfUsage(result['usage']);
                if (usage !== null && total(usage) > 0) {
                    reported.set(this.model ?? 'unknown', {
                        tokens: usage,
                        costUsd: claudeCodeCost,
                    });
                }
            }
            for (const [reportedModel, entry] of reported) {
                // The messages' name for the model when they have it (a cloud names it
                // otherwise), so its tokens are matched, not counted again.
                const model =
                    [...run.keys()].find(
                        (one) => normalModelId(one) === normalModelId(reportedModel),
                    ) ?? reportedModel;
                const price = claudePriceOf(model);
                const streamed = run.get(model);
                const extra = resumed ? ZERO : beyond(entry.tokens, streamed?.tokens ?? ZERO);
                if (price === null) {
                    // A model the table does not know: Claude Code's cost is all there is.
                    run.set(model, {
                        tokens: add(streamed?.tokens ?? ZERO, extra),
                        costUsd: entry.costUsd,
                        claudeCode: true,
                    });
                } else if (total(extra) > 0) {
                    addShare(run, model, {
                        tokens: extra,
                        costUsd: costOfTokens(flatPrice(price), extra),
                        claudeCode: false,
                    });
                }
            }
            if (claudeCodeCost !== null) {
                this.claudeCodeCost = (this.claudeCodeCost ?? 0) + claudeCodeCost;
                if (!resumed) this.crossCheck(run, claudeCodeCost);
            }
            const turns = count(result['num_turns']);
            this.doneTurns += !resumed && turns > 0 ? turns : this.currentTurns;
        } else {
            this.doneTurns += this.currentTurns;
        }
        for (const [model, share] of run) {
            // A model without a price and without Claude Code's word: its cost is unknown.
            addShare(
                this.done,
                model,
                share.costUsd === null ? { ...share, claudeCode: true } : share,
            );
        }
        this.current.clear();
        this.streaming.clear();
        this.currentTurns = 0;
        this.currentResumed = false;
    }

    /** Logs a warning when Claude Code's cost of a new session is far from the table's. */
    private crossCheck(run: ReadonlyMap<string, ModelShare>, claudeCodeCost: number): void {
        const shares = [...run.values()];
        if (shares.some((share) => share.claudeCode || share.costUsd === null)) return;
        const ours = shares.reduce((sum, share) => sum + (share.costUsd ?? 0), 0);
        const larger = Math.max(ours, claudeCodeCost);
        if (larger < CROSS_CHECK_MIN_USD) return;
        if (Math.abs(ours - claudeCodeCost) <= CROSS_CHECK_TOLERANCE * larger) return;
        this.options.warn?.(
            `! Cost check: Landed priced this run at $${ours.toFixed(4)} (${[...run.keys()].join(', ')}); Claude Code reported $${claudeCodeCost.toFixed(4)}. Landed's price is used.`,
        );
    }

    /** Each model's share: the runs that are over and the one going on. */
    private shares(): Map<string, ModelShare> {
        const shares = new Map<string, ModelShare>();
        for (const [model, share] of this.done) addShare(shares, model, share);
        for (const answer of this.current.values()) {
            addShare(shares, answer.model, {
                ...answer,
                claudeCode: answer.costUsd === null,
            });
        }
        return shares;
    }

    /** The usage so far: the runs that are over and the one going on. */
    live(): JobLiveUsage {
        const shares = [...this.shares()];
        const models: ClaudeModelUsage[] = shares
            .map(([model, share]) => ({
                ...share.tokens,
                model,
                costUsd: share.costUsd === null ? null : round(share.costUsd),
            }))
            .slice(0, 20);
        const tokens = shares.reduce<ClaudeTokens>(
            (sum, [, share]) => add(sum, share.tokens),
            ZERO,
        );
        const cost = shares.reduce<number | null>(
            (sum, [, share]) => addCost(sum, share.costUsd),
            null,
        );
        const byClaudeCode = shares.some(
            ([, share]) => share.claudeCode && total(share.tokens) > 0,
        );
        let priced: UsagePricing | null = null;
        if (byClaudeCode) priced = 'claude-code';
        else if (cost !== null) priced = 'table';
        return {
            ...tokens,
            turns: this.doneTurns + this.currentTurns,
            model: mainModel(models) ?? this.model,
            costUsd: cost === null ? null : round(cost),
            models,
            priced,
            authMode: this.options.authMode ?? 'unknown',
        };
    }

    /** The job's cost so far: from the table, Claude Code's for unknown models. */
    costUsd(): number | null {
        return this.live().costUsd;
    }

    /** What the job used, to report with its end; null when no run said anything. */
    total(): ClaudeUsage | null {
        if (!this.seen) return null;
        const live = this.live();
        return {
            inputTokens: live.inputTokens,
            outputTokens: live.outputTokens,
            cacheWriteTokens: live.cacheWriteTokens,
            cacheReadTokens: live.cacheReadTokens,
            models: live.models,
            claudeCodeCostUsd: this.claudeCodeCost === null ? null : round(this.claudeCodeCost),
            priced: live.priced,
            authMode: live.authMode,
        };
    }

    private changed(): void {
        this.options.onChange?.(this.live());
    }
}
