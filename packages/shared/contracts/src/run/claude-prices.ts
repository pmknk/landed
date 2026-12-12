// What Claude's tokens cost on the Anthropic API, per million tokens (MTok), in USD, so a worker
// can price each answer of a `claude` run itself instead of trusting Claude Code's
// `total_cost_usd` (which is lost when a run is stopped before its result, and may count a
// resumed session's earlier runs again).
//
// Source: the "Model pricing" table of https://platform.claude.com/docs/en/about-claude/pricing,
// read on CLAUDE_PRICES_AS_OF. These are first-party API list prices: no batch discount, no
// partner-cloud (Bedrock, Vertex) prices, no taxes. On a Claude subscription (Pro/Max login)
// nobody pays per token, so what this table gives is an API-equivalent cost, not a bill. Update
// the table (and the date) when Anthropic changes its prices or releases a model; a model the
// table does not know is priced with Claude Code's own number instead (`priced: 'claude-code'`).

/** When the prices below were read from the pricing page. */
export const CLAUDE_PRICES_AS_OF = '2026-12-12';

/** One model's prices, USD per million tokens. */
export interface ClaudePrice {
    /** Fresh input tokens. */
    readonly input: number;
    readonly output: number;
    /** Writes to the 5-minute prompt cache (1.25× input). */
    readonly cacheWrite5m: number;
    /** Writes to the 1-hour prompt cache (2× input). */
    readonly cacheWrite1h: number;
    /** Cache hits and refreshes. */
    readonly cacheRead: number;
    /**
     * Prices for a request whose prompt (input + cache read + cache write) is above
     * `aboveTokens`, for a model priced by prompt length.
     */
    readonly longPrompt?: { readonly aboveTokens: number; readonly price: ClaudePrice };
    /** What fast mode (`usage.speed: "fast"`) multiplies every price by, where it exists. */
    readonly fastMultiplier?: number;
}

const price = (
    input: number,
    output: number,
    cacheRead: number,
    extra: Pick<ClaudePrice, 'longPrompt' | 'fastMultiplier'> = {},
): ClaudePrice => ({
    input,
    output,
    cacheWrite5m: input * 1.25,
    cacheWrite1h: input * 2,
    cacheRead,
    ...extra,
});

/**
 * Model id prefixes and their prices. A model id matches the longest prefix that is followed by
 * nothing or by a `-` and a date (`claude-sonnet-4-5-20250929`), so `claude-opus-5` does not
 * price `claude-opus-5-5`.
 */
export const CLAUDE_PRICES: Readonly<Record<string, ClaudePrice>> = {
    'claude-fable-5-2': price(8, 40, 0.2, { fastMultiplier: 2 }),
    'claude-mythos-5-2': price(8, 40, 0.2, { fastMultiplier: 2 }),
    'claude-fable-5-1': price(10, 50, 0.25),
    'claude-mythos-5-1': price(10, 50, 0.25),
    'claude-fable-5': price(10, 50, 1),
    'claude-mythos-5': price(10, 50, 1),
    'claude-opus-5-5': price(4, 20, 0.2, { fastMultiplier: 2 }),
    'claude-opus-5': price(5, 25, 0.5, { fastMultiplier: 2 }),
    'claude-opus-4-8': price(5, 25, 0.5),
    'claude-opus-4-7': price(5, 25, 0.5),
    'claude-opus-4-6': price(5, 25, 0.5),
    'claude-opus-4-5': price(5, 25, 0.5),
    'claude-opus-4-1': price(15, 75, 1.5),
    'claude-opus-4': price(15, 75, 1.5),
    'claude-sonnet-5-5': price(2, 10, 0.1),
    'claude-sonnet-5': price(2, 10, 0.2),
    'claude-sonnet-4-6': price(3, 15, 0.3),
    'claude-sonnet-4-5': price(3, 15, 0.3),
    'claude-sonnet-4': price(3, 15, 0.3),
    'claude-haiku-5-5': price(0.1, 0.5, 0.01, {
        longPrompt: { aboveTokens: 100_000, price: price(0.5, 2.5, 0.05) },
    }),
    'claude-haiku-4-5': price(1, 5, 0.1),
};

/**
 * A model id as Claude Code or a cloud names it, reduced to the API's id: lower case, without a
 * context-window suffix (`[1m]`), a cloud prefix (`us.anthropic.`), a version (`-v1:0`) or a
 * snapshot date (`@20251101`).
 */
export function normalModelId(model: string): string {
    let id = model
        .trim()
        .toLowerCase()
        .replace(/\[[^\]]*\]$/, '');
    const at = id.indexOf('claude-');
    if (at > 0) id = id.slice(at);
    return id.replace(/-v\d+(:\d+)?$/, '').replace(/@\d{8}$/, '');
}

/** The prices of a model by its id; null for a model the table does not know. */
export function claudePriceOf(model: string | null | undefined): ClaudePrice | null {
    if (!model) return null;
    const id = normalModelId(model);
    let best: string | null = null;
    for (const prefix of Object.keys(CLAUDE_PRICES)) {
        if (id !== prefix && !/^-\d{8}$/.test(id.slice(prefix.length))) continue;
        if (!id.startsWith(prefix)) continue;
        if (best === null || prefix.length > best.length) best = prefix;
    }
    return best === null ? null : (CLAUDE_PRICES[best] ?? null);
}

/** One answer's tokens, as the cost of a message is worked out from them. */
export interface PricedTokens {
    readonly inputTokens: number;
    readonly outputTokens: number;
    /** All cache writes; `cacheWrite1hTokens` of them went to the 1-hour cache. */
    readonly cacheWriteTokens: number;
    readonly cacheWrite1hTokens?: number;
    readonly cacheReadTokens: number;
    /** `fast` for a request in fast mode. */
    readonly speed?: string | null;
}

/** What `tokens` cost at `price`, in USD. */
export function costOfTokens(price: ClaudePrice, tokens: PricedTokens): number {
    const prompt = tokens.inputTokens + tokens.cacheWriteTokens + tokens.cacheReadTokens;
    const rates =
        price.longPrompt !== undefined && prompt > price.longPrompt.aboveTokens
            ? price.longPrompt.price
            : price;
    const write1h = Math.min(tokens.cacheWrite1hTokens ?? 0, tokens.cacheWriteTokens);
    const usd =
        (tokens.inputTokens * rates.input +
            tokens.outputTokens * rates.output +
            (tokens.cacheWriteTokens - write1h) * rates.cacheWrite5m +
            write1h * rates.cacheWrite1h +
            tokens.cacheReadTokens * rates.cacheRead) /
        1_000_000;
    return tokens.speed === 'fast' && price.fastMultiplier !== undefined
        ? usd * price.fastMultiplier
        : usd;
}
