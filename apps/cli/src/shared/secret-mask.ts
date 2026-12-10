/** What a secret value is replaced with in every line a worker logs or sends. */
export const MASKED = '••••••';

/**
 * Hides secret values in text: every secret of the worker, and its token. The longest values
 * go first, so a secret that holds another is hidden whole.
 */
export class SecretMask {
    private readonly values: readonly string[];

    constructor(values: Iterable<string>) {
        this.values = [...new Set([...values].filter((value) => value !== ''))].sort(
            (a, b) => b.length - a.length,
        );
    }

    mask(text: string): string {
        let masked = text;
        for (const value of this.values) {
            if (masked.includes(value)) masked = masked.split(value).join(MASKED);
        }
        return masked;
    }
}
