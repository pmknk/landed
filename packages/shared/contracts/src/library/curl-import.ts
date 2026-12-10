import {
    HttpMethod,
    MAX_HTTP_RETRIES,
    MAX_HTTP_TIMEOUT_SECONDS,
    placeholdersOf,
    type BlockInput,
    type HttpHeader,
    type HttpRequest,
} from './block.schema';

// "Import from curl": a pasted curl command becomes an HTTP block's request. Pure, so the web
// app fills the New block dialog as the person pastes. A credential in a header is never kept:
// it becomes a worker secret the block names, set on each worker with `landed secret set`.

/** What a curl command makes: the request, the inputs its placeholders name, its secrets. */
export interface CurlImport {
    readonly request: HttpRequest;
    /** One required input per `{name}` placeholder of the URL, headers or body. */
    readonly inputs: BlockInput[];
    /** The worker secrets that replaced credentials, each once. */
    readonly secrets: string[];
}

/** Why a command could not be read. */
export type CurlImportFailure = 'notCurl' | 'unclosedQuote' | 'noUrl';

export type CurlImportResult =
    | { readonly ok: true; readonly value: CurlImport }
    | { readonly ok: false; readonly reason: CurlImportFailure };

/** Header names whose value is a credential, in lower case. */
const CREDENTIAL_HEADERS = new Set([
    'authorization',
    'proxy-authorization',
    'cookie',
    'x-api-key',
    'api-key',
    'apikey',
    'x-auth-token',
    'x-access-token',
    'private-token',
]);

/** Whether a header's value is a credential, by its name. */
const isCredentialHeader = (name: string): boolean => {
    const lower = name.toLowerCase();
    return CREDENTIAL_HEADERS.has(lower) || /(?:token|secret|api-?key|auth)/.test(lower);
};

/** The scheme words kept in front of a secret (`Bearer <secret>`). */
const AUTH_SCHEME = /^(Bearer|Basic|Token|Bot|Digest|ApiKey)\s+/i;

/** Options that take a value but change nothing Landed keeps. */
const IGNORED_WITH_VALUE = new Set([
    '-o',
    '--output',
    '-w',
    '--write-out',
    '-b',
    '--cookie-jar',
    '-c',
    '-e',
    '--referer',
    '--connect-timeout',
    '--retry-delay',
    '--retry-max-time',
    '-x',
    '--proxy',
    '--cacert',
    '--cert',
    '--key',
    '-r',
    '--range',
    '-T',
    '--upload-file',
    '-F',
    '--form',
    '--resolve',
    '--limit-rate',
]);

const DATA_OPTIONS = new Set([
    '-d',
    '--data',
    '--data-raw',
    '--data-binary',
    '--data-ascii',
    '--data-urlencode',
]);

/** A command split into words as a POSIX shell would, without expanding anything. */
function wordsOf(command: string): string[] | null {
    const words: string[] = [];
    let word: string | null = null;
    let quote: '"' | "'" | null = null;
    const text = command.replace(/\r\n?/g, '\n');
    for (let at = 0; at < text.length; at += 1) {
        const char = text.charAt(at);
        if (quote === "'") {
            if (char === "'") quote = null;
            else word = (word ?? '') + char;
            continue;
        }
        if (quote === '"') {
            if (char === '"') quote = null;
            else if (char === '\\' && /["\\$`\n]/.test(text.charAt(at + 1))) {
                at += 1;
                if (text.charAt(at) !== '\n') word = (word ?? '') + text.charAt(at);
            } else word = (word ?? '') + char;
            continue;
        }
        if (char === '\\') {
            at += 1;
            // A backslash before a line break continues the line.
            if (at < text.length && text.charAt(at) !== '\n') word = (word ?? '') + text.charAt(at);
            continue;
        }
        if (char === "'" || char === '"') {
            quote = char;
            word = word ?? '';
            continue;
        }
        if (/\s/.test(char)) {
            if (word !== null) words.push(word);
            word = null;
            continue;
        }
        word = (word ?? '') + char;
    }
    if (quote !== null) return null;
    if (word !== null) words.push(word);
    return words;
}

/**
 * The secret a credential becomes: the shell variable it was read from (`$JIRA_TOKEN`), else
 * one named after the host's first meaningful label (`jira.example.com` → `JIRA_TOKEN`; a Jira
 * Cloud site `<company>.atlassian.net` → `JIRA_TOKEN`) and,
 * for a header other than `Authorization`, the header (`X-Api-Key` → `JIRA_X_API_KEY`).
 */
function secretNameOf(value: string, url: string, header: string): string {
    const variable = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/.exec(value.trim());
    if (variable?.[1] && /^[A-Z][A-Z0-9_]*$/.test(variable[1])) return variable[1];
    // The host: after the scheme and any user, before a port, path, query or fragment.
    const host = /^[a-z]+:\/\/(?:[^@/?#]*@)?([^:/?#]*)/i.exec(url)?.[1]?.toLowerCase() ?? '';
    const labels = host.split('.').filter((label) => label !== '');
    const meaningful = labels
        .slice(0, Math.max(1, labels.length - 1))
        .find((label) => !['api', 'www', 'app', 'rest'].includes(label.toLowerCase()));
    // Jira Cloud sites are `<company>.atlassian.net`.
    const product = host.endsWith('.atlassian.net') ? 'jira' : meaningful;
    const stem = (product ?? labels[0] ?? 'API').toUpperCase().replace(/[^A-Z0-9]+/g, '_');
    const base = /^[A-Z]/.test(stem) ? stem : `API_${stem}`;
    const lower = header.toLowerCase();
    const suffix =
        lower === 'authorization' || lower === 'proxy-authorization'
            ? 'TOKEN'
            : header.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
    return `${base}_${suffix}`.replace(/_+/g, '_').replace(/_$/, '').slice(0, 64);
}

/** A whole number of seconds within the limits, or the default. */
function secondsOf(value: string, fallback: number, max: number): number {
    const seconds = Math.ceil(Number(value));
    return Number.isFinite(seconds) && seconds >= 1 ? Math.min(seconds, max) : fallback;
}

/**
 * Reads a curl command: `-X`/`--request`, the URL (or `--url`), `-H`/`--header`, the body
 * (`-d`, `--data`, `--data-raw`, `--data-binary`, `--json`), `-m`/`--max-time` and `--retry`.
 * Without `-X` a body makes it a POST. A credential header keeps its scheme word and reads the
 * rest from a worker secret. Every `{name}` placeholder becomes a required input.
 */
export function parseCurl(command: string): CurlImportResult {
    const words = wordsOf(command.trim());
    if (words === null) return { ok: false, reason: 'unclosedQuote' };
    if (words[0] !== 'curl') return { ok: false, reason: 'notCurl' };

    let method: string | null = null;
    let url: string | null = null;
    let json = false;
    let timeoutSeconds = 30;
    let retries = 0;
    const rawHeaders: [string, string][] = [];
    const bodies: string[] = [];

    for (let at = 1; at < words.length; at += 1) {
        const word = words[at] ?? '';
        // `--name=value`, and a short option with its value attached (`-XPOST`).
        let option = word;
        let attached: string | null = null;
        if (word.startsWith('--') && word.includes('=')) {
            option = word.slice(0, word.indexOf('='));
            attached = word.slice(word.indexOf('=') + 1);
        } else if (/^-[A-Za-z]./.test(word)) {
            option = word.slice(0, 2);
            attached = word.slice(2);
        }
        const value = (): string => {
            if (attached !== null) return attached;
            at += 1;
            return words[at] ?? '';
        };

        if (option === '-X' || option === '--request') method = value().toUpperCase();
        else if (option === '--url') url = value();
        else if (option === '-H' || option === '--header') {
            const header = value();
            const colon = header.indexOf(':');
            if (colon > 0) {
                rawHeaders.push([header.slice(0, colon).trim(), header.slice(colon + 1).trim()]);
            }
        } else if (DATA_OPTIONS.has(option)) bodies.push(value());
        else if (option === '--json') {
            bodies.push(value());
            json = true;
        } else if (option === '-m' || option === '--max-time') {
            timeoutSeconds = secondsOf(value(), 30, MAX_HTTP_TIMEOUT_SECONDS);
        } else if (option === '--retry') {
            const count = Math.trunc(Number(value()));
            retries = Number.isFinite(count) ? Math.max(0, Math.min(count, MAX_HTTP_RETRIES)) : 0;
        } else if (option === '-u' || option === '--user') {
            value();
            rawHeaders.push(['Authorization', 'Basic credentials']);
        } else if (option === '-A' || option === '--user-agent') {
            rawHeaders.push(['User-Agent', value()]);
        } else if (IGNORED_WITH_VALUE.has(option)) value();
        else if (!word.startsWith('-') && url === null) url = word;
    }

    if (url === null || url === '') return { ok: false, reason: 'noUrl' };
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;

    if (json) {
        const names = rawHeaders.map(([name]) => name.toLowerCase());
        if (!names.includes('content-type')) rawHeaders.push(['Content-Type', 'application/json']);
        if (!names.includes('accept')) rawHeaders.push(['Accept', 'application/json']);
    }
    const body = bodies.join('&');
    const parsedMethod = HttpMethod.safeParse(method ?? (body === '' ? 'GET' : 'POST'));

    const secrets: string[] = [];
    const headers: HttpHeader[] = rawHeaders.map(([name, value]) => {
        if (!isCredentialHeader(name)) return { name, value };
        const scheme = AUTH_SCHEME.exec(value);
        const prefix = scheme ? `${scheme[1] ?? ''} ` : '';
        const secret = secretNameOf(value.slice(scheme?.[0].length ?? 0), url, name);
        if (!secrets.includes(secret)) secrets.push(secret);
        return { name, value: { secret, prefix } };
    });

    const texts = [
        url,
        body,
        ...headers.flatMap(({ value }) => (typeof value === 'string' ? [value] : [])),
    ];
    const names = [...new Set(texts.flatMap(placeholdersOf))];

    return {
        ok: true,
        value: {
            request: {
                method: parsedMethod.success ? parsedMethod.data : HttpMethod.enum.GET,
                url,
                headers,
                body,
                timeoutSeconds,
                retries,
            },
            inputs: names.map((name) => ({ name, description: '', required: true })),
            secrets,
        },
    };
}
