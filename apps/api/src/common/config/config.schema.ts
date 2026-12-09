import { isIP } from 'node:net';
import { z } from 'zod';

/** The deployment variables this schema reads. */
export const ConfigVariable = z.enum([
    'LANDED_PUBLIC_URL',
    'LANDED_SIGNUP',
    'LANDED_DATABASE_URL',
    'LANDED_TRUSTED_PROXIES',
]);
export type ConfigVariable = z.infer<typeof ConfigVariable>;

/** Why a variable was refused. */
export const ConfigIssueReason = z.enum({
    Missing: 'missing',
    NotAUrl: 'not-a-url',
    NotAnOrigin: 'not-an-origin',
    NotHttps: 'not-https',
    NotASwitch: 'not-a-switch',
    NotAProxyAddress: 'not-a-proxy-address',
});
export type ConfigIssueReason = z.infer<typeof ConfigIssueReason>;

/** One refused variable, without its value. */
export interface ConfigIssue {
    readonly variable: ConfigVariable;
    readonly reason: ConfigIssueReason;
}

/** The deployment config, parsed once at start-up and injected as `APP_CONFIG`. */
export interface AppConfig {
    /** The web app's origin: lower-case scheme and host, optional port, no trailing `/`. */
    readonly publicUrl: string;
    /** Whether the deployment allows creating an account (`LANDED_SIGNUP`); on by default. */
    readonly signup: boolean;
    /** The Postgres connection string (a secret), exactly as set. */
    readonly databaseUrl: string;
    /**
     * The reverse proxies whose `X-Forwarded-For` is believed for the client's address, as
     * Express's `trust proxy` takes them: IP addresses, subnets and its named ranges. The
     * sign-in throttle counts attempts per that address.
     */
    readonly trustedProxies: string[];
}

/** The named address ranges Express's `trust proxy` knows. */
export const ProxyRange = {
    Loopback: 'loopback',
    LinkLocal: 'linklocal',
    UniqueLocal: 'uniquelocal',
} as const;
export type ProxyRange = (typeof ProxyRange)[keyof typeof ProxyRange];

const PROXY_RANGES: readonly string[] = Object.values(ProxyRange);

/** What `LANDED_SIGNUP` may be set to. */
export const Switch = { On: 'on', Off: 'off' } as const;
export type Switch = (typeof Switch)[keyof typeof Switch];

/** What each reason tells the operator; never the value. */
const EXPLANATIONS: Readonly<Record<ConfigIssueReason, string>> = {
    [ConfigIssueReason.enum.Missing]: 'is not set',
    [ConfigIssueReason.enum.NotAUrl]: 'is not an absolute URL',
    [ConfigIssueReason.enum.NotAnOrigin]:
        'must be an origin (scheme, host and optional port), with no path, query or fragment',
    [ConfigIssueReason.enum.NotHttps]: 'must use https (http only on localhost or 127.0.0.1)',
    [ConfigIssueReason.enum.NotASwitch]: `must be ${Switch.On} or ${Switch.Off}`,
    [ConfigIssueReason.enum.NotAProxyAddress]:
        `names a proxy that is not an IP address, a subnet or one of ${PROXY_RANGES.join(', ')}`,
};

/** An environment the app refuses to start with: every refused variable, never its value. */
export class ConfigError extends Error {
    constructor(readonly issues: readonly ConfigIssue[]) {
        super(
            `Invalid deployment config: ${issues
                .map(({ variable, reason }) => `${variable} ${EXPLANATIONS[reason]}`)
                .join('; ')}.`,
        );
        this.name = 'ConfigError';
    }
}

/** Hosts where plain http is allowed, for local development. */
const LOCAL_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1']);

/** Whether `url` uses https, or plain http on a local host. */
function isHttpsOrLocal(url: URL): boolean {
    return url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname));
}

/** Records `reason` as the issue (the issue's message is only the reason, never the value). */
function refuse(ctx: z.RefinementCtx, reason: ConfigIssueReason): typeof z.NEVER {
    ctx.addIssue({ code: 'custom', message: reason });
    return z.NEVER;
}

/**
 * `LANDED_PUBLIC_URL`: an https origin (http only on a local host), as its normalized origin.
 * Anything after the host and port, credentials included, makes it not an origin.
 */
const PublicUrl = z
    .string()
    .optional()
    .transform((value, ctx) => {
        if (!value) return refuse(ctx, ConfigIssueReason.enum.Missing);
        if (!URL.canParse(value)) return refuse(ctx, ConfigIssueReason.enum.NotAUrl);
        const url = new URL(value);
        if (!isHttpsOrLocal(url)) return refuse(ctx, ConfigIssueReason.enum.NotHttps);
        if (url.href !== `${url.origin}/`) return refuse(ctx, ConfigIssueReason.enum.NotAnOrigin);
        return url.origin;
    });

/**
 * `LANDED_SIGNUP`: `on` or `off` in any letter case, trimmed; on when unset, empty or blank.
 */
const SignUpSwitch = z
    .string()
    .optional()
    .transform((value, ctx): boolean => {
        const normalized = (value ?? '').trim().toLowerCase();
        if (normalized === '' || normalized === Switch.On) return true;
        if (normalized === Switch.Off) return false;
        return refuse(ctx, ConfigIssueReason.enum.NotASwitch);
    });

/**
 * `LANDED_DATABASE_URL`: a connection string, a secret with no default. It must be an
 * absolute URL and is kept exactly as set.
 */
const ConnectionString = z
    .string()
    .optional()
    .transform((value, ctx) => {
        if (!value) return refuse(ctx, ConfigIssueReason.enum.Missing);
        if (!URL.canParse(value)) return refuse(ctx, ConfigIssueReason.enum.NotAUrl);
        return value;
    });

/** Whether `item` is a named range, an IP address, or a subnet as `<address>/<prefix length>`. */
function isProxyAddress(item: string): boolean {
    if (PROXY_RANGES.includes(item)) return true;
    const [address = '', prefix, ...rest] = item.split('/');
    const version = isIP(address);
    if (version === 0 || rest.length > 0) return false;
    if (prefix === undefined) return true;
    const bits = version === 4 ? 32 : 128;
    return /^\d{1,3}$/.test(prefix) && Number(prefix) <= bits;
}

/**
 * `LANDED_TRUSTED_PROXIES`: a comma list of the reverse proxies in front of the API (IP
 * addresses, subnets, or `loopback`, `linklocal`, `uniquelocal`), trimmed and
 * de-duplicated; only `loopback` when it names none. A hop count or `true` would let a
 * client forge its address, and so dodge the sign-in throttle, so neither is accepted.
 */
const TrustedProxies = z
    .string()
    .optional()
    .transform((value, ctx): string[] => {
        const items = new Set(
            (value ?? '')
                .split(',')
                .map((item) => item.trim())
                .filter((item) => item !== ''),
        );
        if (items.size === 0) return [ProxyRange.Loopback];
        if (![...items].every(isProxyAddress))
            return refuse(ctx, ConfigIssueReason.enum.NotAProxyAddress);
        return [...items];
    });

/** The environment variables the app reads at start-up; any other variable is ignored. */
const Environment = z
    .object({
        [ConfigVariable.enum.LANDED_PUBLIC_URL]: PublicUrl,
        [ConfigVariable.enum.LANDED_SIGNUP]: SignUpSwitch,
        [ConfigVariable.enum.LANDED_DATABASE_URL]: ConnectionString,
        [ConfigVariable.enum.LANDED_TRUSTED_PROXIES]: TrustedProxies,
    } satisfies Record<ConfigVariable, z.ZodType>)
    .transform(
        (env): AppConfig => ({
            publicUrl: env.LANDED_PUBLIC_URL,
            signup: env.LANDED_SIGNUP,
            databaseUrl: env.LANDED_DATABASE_URL,
            trustedProxies: env.LANDED_TRUSTED_PROXIES,
        }),
    );

/**
 * Parses the deployment config from `env`. Throws one `ConfigError` naming every refused
 * variable and why; neither the error nor its issues hold a value.
 */
export function parseConfig(env: Readonly<Record<string, string | undefined>>): AppConfig {
    const result = Environment.safeParse(env);
    if (result.success) return result.data;
    const refused: ConfigIssue[] = result.error.issues.map((issue) => ({
        variable: ConfigVariable.parse(issue.path[0]),
        reason: ConfigIssueReason.parse(issue.message),
    }));
    const order = ConfigVariable.options;
    throw new ConfigError(
        refused.sort((a, b) => order.indexOf(a.variable) - order.indexOf(b.variable)),
    );
}
