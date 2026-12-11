// Masks what looks like a credential in a text that leaves Landed's own records for Claude, such
// as the tail of a job's log that "Ask AI" reads: tokens with a known shape, private keys, the
// value after a word like `password=` or `Authorization: Bearer`, and a user and password in a
// URL. Worker secrets are masked by the worker before a line is sent; this catches the rest.

const MASK = '***';

const PATTERNS: readonly [RegExp, string][] = [
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, MASK],
    [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, MASK],
    [/\bsk-[A-Za-z0-9_-]{16,}/g, MASK],
    [/\blanded_[a-z]{2,8}_[A-Za-z0-9_-]{8,}/g, MASK],
    [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, MASK],
    [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, MASK],
    [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, MASK],
    [/\b(Bearer|Basic|Token)(\s+)[A-Za-z0-9._~+/=-]{12,}/gi, `$1$2${MASK}`],
    [
        /\b((?:[a-z0-9_-]*?(?:api[_-]?key|apikey|secret|token|passw(?:or)?d|pwd|access[_-]?key|private[_-]?key|client[_-]?secret|credentials?))["']?\s*[:=]\s*["']?)([^\s"'&,;]{6,})/gi,
        `$1${MASK}`,
    ],
    [/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi, `$1${MASK}@`],
];

/** The text with every value that looks like a credential replaced by `***`. */
export function maskCredentials(text: string): string {
    let masked = text;
    for (const [pattern, replacement] of PATTERNS) masked = masked.replace(pattern, replacement);
    return masked;
}
