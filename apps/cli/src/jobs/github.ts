import { childEnv, runChild } from '../shared/child-process';

// GitHub for the Push & PR and Wait blocks: the `gh` command line when it is installed and
// signed in, otherwise GitHub's REST API with a token from the worker's secrets. The token is
// sent only in the Authorization header of requests to GitHub and never logged.

/** GitHub's REST API. */
const GITHUB_API = 'https://api.github.com';

/** How long one `gh` call or API request may take. */
const CALL_TIMEOUT_MS = 60_000;

/** A repository on GitHub, as its remote's URL names it. */
export interface GitHubRepo {
    readonly owner: string;
    readonly name: string;
}

/**
 * The GitHub repository a remote URL points to (`https://github.com/o/r.git`,
 * `git@github.com:o/r.git`, `ssh://git@github.com/o/r`); null for anything else, e.g. a folder.
 */
export function gitHubRepoOf(url: string): GitHubRepo | null {
    const match =
        /^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/(?:[^@/]+@)?|[^@/\s]+@)github\.com[:/]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(
            url.trim(),
        );
    if (match === null) return null;
    const [, owner, name] = match;
    return owner === undefined || name === undefined ? null : { owner, name };
}

/** What a `gh` call printed and how it exited. */
export interface GhResult {
    readonly ok: boolean;
    readonly stdout: string;
    readonly stderr: string;
}

/** Runs `gh` without prompts in `cwd`; never throws. */
export async function gh(
    cwd: string,
    args: readonly string[],
    signal: AbortSignal,
): Promise<GhResult> {
    const out: string[] = [];
    const err: string[] = [];
    const exit = await runChild('gh', args, {
        cwd,
        env: childEnv({ GH_PROMPT_DISABLED: '1', NO_COLOR: '1', GH_NO_UPDATE_NOTIFIER: '1' }),
        signal,
        timeoutMs: CALL_TIMEOUT_MS,
        onStdoutLine: (line) => out.push(line),
        onStderrLine: (line) => err.push(line),
    });
    return {
        ok: exit.startError === null && exit.code === 0,
        stdout: out.join('\n').trim(),
        stderr: exit.startError !== null ? exit.startError.message : err.join('\n').trim(),
    };
}

/** Whether `gh` is installed on this worker and signed in to GitHub. */
export async function ghReady(cwd: string, signal: AbortSignal): Promise<boolean> {
    return (await gh(cwd, ['auth', 'status', '--hostname', 'github.com'], signal)).ok;
}

/** A failed GitHub API request, with GitHub's message (never the token). */
export class GitHubApiError extends Error {
    override readonly name = 'GitHubApiError';

    constructor(
        readonly status: number,
        message: string,
    ) {
        super(message);
    }
}

/** GitHub's REST API with one token. */
export class GitHubApi {
    constructor(
        private readonly token: string,
        private readonly signal: AbortSignal,
    ) {}

    /** A JSON request to `path` (`/repos/o/r/pulls`); its JSON answer. */
    async json(method: string, path: string, body?: unknown): Promise<unknown> {
        const response = await this.request(method, path, body);
        return response.status === 204 ? null : ((await response.json()) as unknown);
    }

    /** A request whose answer is text (a job's log). */
    async text(path: string): Promise<string> {
        return (await this.request('GET', path)).text();
    }

    private async request(method: string, path: string, body?: unknown): Promise<Response> {
        const response = await fetch(`${GITHUB_API}${path}`, {
            method,
            headers: {
                Accept: 'application/vnd.github+json',
                Authorization: `Bearer ${this.token}`,
                'X-GitHub-Api-Version': '2022-11-28',
                'User-Agent': 'landed-worker',
                ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.any([this.signal, AbortSignal.timeout(CALL_TIMEOUT_MS)]),
            redirect: 'follow',
        });
        if (!response.ok) {
            const answer = (await response.json().catch(() => null)) as {
                message?: unknown;
            } | null;
            const message = typeof answer?.message === 'string' ? answer.message : '';
            throw new GitHubApiError(
                response.status,
                `GitHub answered ${response.status} to ${method} ${path}${message === '' ? '' : `: ${message}`}`,
            );
        }
        return response;
    }
}

/** A record's field as text, or `''`. */
export function textOf(value: unknown, key: string): string {
    if (typeof value !== 'object' || value === null) return '';
    const field = (value as Record<string, unknown>)[key];
    return typeof field === 'string' ? field : typeof field === 'number' ? String(field) : '';
}

/** A record's field as a list, or `[]`. */
export function listOf(value: unknown, key?: string): unknown[] {
    const list =
        key === undefined
            ? value
            : typeof value === 'object' && value !== null
              ? (value as Record<string, unknown>)[key]
              : undefined;
    return Array.isArray(list) ? list : [];
}

/** Parses JSON, or null. */
export function parsedJson(text: string): unknown {
    try {
        return JSON.parse(text) as unknown;
    } catch {
        return null;
    }
}
