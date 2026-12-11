/** A cost in US dollars as the panel shows it: `$0.12`, `$0.004` below a cent. */
export function formatCost(usd: number): string {
    if (usd > 0 && usd < 0.01) return `$${usd.toFixed(3)}`;
    return `$${usd.toFixed(2)}`;
}
