import { parseArgs } from 'node:util';
import { WorkerToken } from '@landed/contracts';

/** Where a worker connects when neither --host nor LANDED_HOST says otherwise: a local Landed. */
export const DEFAULT_HOST = 'http://localhost:4200';

export const WORKER_USAGE = `Usage: landed worker [--token <landed_wk_…>] [--host <url>] [--api <url>] [--allow-terminal]

Connects this machine to a Landed workspace as its worker. Landed reaches your code through
it: the code stays on this machine. It runs the workspace's jobs one at a time, each in a git
worktree of its ticket's branch under <project folder>/.landed/worktrees, until you stop it
with Ctrl+C. Agents run with Claude Code (\`claude\` on PATH, with your Claude login or
ANTHROPIC_API_KEY); HTTP blocks read their secrets from \`landed secret set\`.

  --token <token>   the worker token from the Landed web app          (env LANDED_TOKEN)
  --host <url>      the Landed app to connect to                       (env LANDED_HOST)
                    default: ${DEFAULT_HOST}
  --api <url>       the API base URL, when it is not <host>/api        (env LANDED_API)
  --allow-terminal  let the person who added this worker, and the workspace's Owner and
                    Admins, open terminals on this machine from the web app; off unless
                    given                                         (env LANDED_ALLOW_TERMINAL=1)
  --pages-dir <path> a folder of pages (one subfolder with an index.html and a page.json per
                    page) Landed may show; repeat it for more folders. Landed keeps a copy of
                    each page that is added, and never reads anything else of this machine
                    for pages
  --help            show this help

Flags win over the environment, so the same command works on a laptop, a server or in CI:

  LANDED_HOST=https://landed.example.com LANDED_TOKEN=landed_wk_… landed worker

Without installing it: npx @landed/cli worker …
From a checkout of the Landed repository: npm run landed -- worker …
`;

/** Where a person gets a worker token; every token error repeats it. */
const WHERE_TO_GET_A_TOKEN =
    'Add a worker on the Workers page of the Landed web app and copy its token.';

/** What `landed worker` runs with. */
export interface WorkerConfig {
    /** The worker's token: a secret, never printed. */
    readonly token: string;
    /** The API's base URL, with no trailing `/`. */
    readonly api: string;
    /** Whether terminals may be opened on this machine (`--allow-terminal`); off by default. */
    readonly allowTerminal: boolean;
    /** The folders pages may come from (`--pages-dir`, repeatable); none by default. */
    readonly pagesDirs: readonly string[];
}

export type WorkerCommand =
    | { readonly kind: 'help' }
    | { readonly kind: 'usage-error'; readonly message: string }
    | { readonly kind: 'worker'; readonly config: WorkerConfig };

type Env = Readonly<Record<string, string | undefined>>;

const isHttpUrl = (value: string) =>
    URL.canParse(value) && ['http:', 'https:'].includes(new URL(value).protocol);

/**
 * Reads `landed worker …` (argv without the `worker` word), with `LANDED_TOKEN`,
 * `LANDED_HOST` and `LANDED_API` as fallbacks. Messages are one line and never hold a value.
 */
export function parseWorkerArguments(argv: readonly string[], env: Env): WorkerCommand {
    let values: {
        token?: string;
        host?: string;
        api?: string;
        help?: boolean;
        'allow-terminal'?: boolean;
        'pages-dir'?: string[];
    };
    try {
        ({ values } = parseArgs({
            args: [...argv],
            options: {
                token: { type: 'string' },
                host: { type: 'string' },
                api: { type: 'string' },
                'allow-terminal': { type: 'boolean' },
                'pages-dir': { type: 'string', multiple: true },
                help: { type: 'boolean', short: 'h' },
            },
            allowPositionals: false,
            strict: true,
        }));
    } catch (error) {
        return {
            kind: 'usage-error',
            message: error instanceof Error ? error.message : String(error),
        };
    }
    if (values.help) return { kind: 'help' };

    const token = (values.token ?? env['LANDED_TOKEN'] ?? '').trim();
    if (token === '') {
        return {
            kind: 'usage-error',
            message: `No worker token: pass --token or set LANDED_TOKEN. ${WHERE_TO_GET_A_TOKEN}`,
        };
    }
    if (!WorkerToken.safeParse(token).success) {
        return {
            kind: 'usage-error',
            message: `The token is not a worker token (landed_wk_…). ${WHERE_TO_GET_A_TOKEN}`,
        };
    }

    const host = (values.host ?? env['LANDED_HOST'] ?? '').trim() || DEFAULT_HOST;
    const explicitApi = (values.api ?? env['LANDED_API'] ?? '').trim();
    const api = explicitApi || `${host.replace(/\/+$/, '')}/api`;
    if (!isHttpUrl(api)) {
        return {
            kind: 'usage-error',
            message: 'The host and API URL must start with http:// or https://',
        };
    }
    const allowTerminal =
        values['allow-terminal'] === true ||
        ['1', 'true', 'yes', 'on'].includes(
            (env['LANDED_ALLOW_TERMINAL'] ?? '').trim().toLowerCase(),
        );
    return {
        kind: 'worker',
        config: {
            token,
            api: api.replace(/\/+$/, ''),
            allowTerminal,
            pagesDirs: (values['pages-dir'] ?? []).map((dir) => dir.trim()).filter(Boolean),
        },
    };
}
