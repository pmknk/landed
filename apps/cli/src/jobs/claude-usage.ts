import type { ClaudeModelUsage, ClaudeTokens, ClaudeUsage, JobLiveUsage } from '@landed/contracts';

// Counts what a job's `claude` runs use, from the messages Claude Code prints (stream-json, or
// the one JSON result of `--output-format json`). While a run goes on, each assistant message's
// `usage` is added up, so the job's progress shows its tokens and turns so far; when the run's
// `result` comes, its own totals (`modelUsage` per model when present, else `usage`) and its
// `total_cost_usd` replace that run's running sums. Runs of one job (a resumed session, a check
// sent back) add up. Nothing here prices tokens: the cost is Claude Code's, known at the end.

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
const count = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
const money = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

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

/** The API's `usage` object (snake case) as tokens. */
function tokensOfUsage(usage: unknown): ClaudeTokens | null {
    if (!isRecord(usage)) return null;
    return {
        inputTokens: count(usage['input_tokens']),
        outputTokens: count(usage['output_tokens']),
        cacheWriteTokens: count(usage['cache_creation_input_tokens']),
        cacheReadTokens: count(usage['cache_read_input_tokens']),
    };
}

/** Claude Code's `modelUsage` (camel case, per model) as each model's share. */
function modelsOf(modelUsage: unknown): ClaudeModelUsage[] {
    if (!isRecord(modelUsage)) return [];
    const models: ClaudeModelUsage[] = [];
    for (const [model, entry] of Object.entries(modelUsage)) {
        if (!isRecord(entry) || model === '') continue;
        models.push({
            model: model.slice(0, 200),
            inputTokens: count(entry['inputTokens']),
            outputTokens: count(entry['outputTokens']),
            cacheWriteTokens: count(entry['cacheCreationInputTokens']),
            cacheReadTokens: count(entry['cacheReadInputTokens']),
            costUsd: money(entry['costUSD']),
        });
    }
    return models.slice(0, 20);
}

/** Adds one run's models to the job's, model by model. */
function mergeModels(
    into: readonly ClaudeModelUsage[],
    more: readonly ClaudeModelUsage[],
): ClaudeModelUsage[] {
    const byModel = new Map(into.map((entry) => [entry.model, entry]));
    for (const entry of more) {
        const known = byModel.get(entry.model);
        byModel.set(
            entry.model,
            known === undefined
                ? entry
                : {
                      ...add(known, entry),
                      model: entry.model,
                      costUsd:
                          known.costUsd === null && entry.costUsd === null
                              ? null
                              : (known.costUsd ?? 0) + (entry.costUsd ?? 0),
                  },
        );
    }
    return [...byModel.values()];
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

export class ClaudeUsageMeter {
    /** The runs that are over. */
    private done: ClaudeTokens = ZERO;
    private doneModels: ClaudeModelUsage[] = [];
    private doneCost: number | null = null;
    private doneTurns = 0;
    /** The run going on: its assistant messages so far, by message id (a message repeats). */
    private current = new Map<string, ClaudeTokens>();
    private currentTurns = 0;
    private model: string | null = null;
    private seen = false;

    /** @param onChange told the usage so far each time it changes. */
    constructor(private readonly onChange?: (usage: JobLiveUsage) => void) {}

    /** One message of a run, as parsed JSON. */
    message(message: unknown): void {
        if (!isRecord(message)) return;
        if (message['type'] === 'system' && message['subtype'] === 'init') {
            if (typeof message['model'] === 'string') this.model = message['model'];
            return;
        }
        if (message['type'] === 'assistant') {
            const inner = message['message'];
            if (!isRecord(inner)) return;
            const tokens = tokensOfUsage(inner['usage']);
            const id = typeof inner['id'] === 'string' ? inner['id'] : `#${this.current.size}`;
            if (!this.current.has(id)) this.currentTurns += 1;
            if (typeof inner['model'] === 'string' && !inner['model'].startsWith('<')) {
                this.model = inner['model'];
            }
            if (tokens !== null) this.current.set(id, tokens);
            this.seen = true;
            this.changed();
            return;
        }
        if (message['type'] === 'result') this.result(message);
    }

    private result(message: Json): void {
        const models = modelsOf(message['modelUsage']);
        const fromModels = models.reduce<ClaudeTokens>((sum, entry) => add(sum, entry), ZERO);
        const usage = tokensOfUsage(message['usage']);
        const tokens = models.length > 0 ? fromModels : (usage ?? this.currentSum());
        this.done = add(this.done, tokens);
        this.doneModels = mergeModels(this.doneModels, models);
        const cost = money(message['total_cost_usd']);
        if (cost !== null) this.doneCost = (this.doneCost ?? 0) + cost;
        const turns = count(message['num_turns']);
        this.doneTurns += turns > 0 ? turns : this.currentTurns;
        this.current.clear();
        this.currentTurns = 0;
        this.seen = true;
        this.changed();
    }

    private currentSum(): ClaudeTokens {
        let sum = ZERO;
        for (const tokens of this.current.values()) sum = add(sum, tokens);
        return sum;
    }

    /** The usage so far: the runs that are over and the one going on. */
    live(): JobLiveUsage {
        return {
            ...add(this.done, this.currentSum()),
            turns: this.doneTurns + this.currentTurns,
            model: mainModel(this.doneModels) ?? this.model,
            costUsd: this.doneCost,
        };
    }

    /** What the job used, to report with its end; null when no run said anything. */
    total(): ClaudeUsage | null {
        if (!this.seen) return null;
        const live = this.live();
        const tokens: ClaudeTokens = {
            inputTokens: live.inputTokens,
            outputTokens: live.outputTokens,
            cacheWriteTokens: live.cacheWriteTokens,
            cacheReadTokens: live.cacheReadTokens,
        };
        // Without `modelUsage`, the whole job counts for the model the run said it used.
        const models: ClaudeModelUsage[] =
            this.doneModels.length > 0
                ? this.doneModels
                : this.model === null
                  ? []
                  : [{ ...tokens, model: this.model, costUsd: this.doneCost }];
        return { ...tokens, models };
    }

    private changed(): void {
        this.onChange?.(this.live());
    }
}
