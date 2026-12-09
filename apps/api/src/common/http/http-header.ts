/** The HTTP headers the API's own code reads or sets (Express compares names in any case). */
export const HttpHeader = {
    CacheControl: 'Cache-Control',
    ContentSecurityPolicy: 'Content-Security-Policy',
    RetryAfter: 'Retry-After',
} as const;
export type HttpHeader = (typeof HttpHeader)[keyof typeof HttpHeader];

/** The `Cache-Control` of responses that carry sessions or credentials: never stored. */
export const NO_STORE = 'no-store';
