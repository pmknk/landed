// The one way the web app talks to the API (ADR 0002: same origin, under /api, cookie
// session). Answers are parsed with the caller's `@landed/contracts` schema, so contract drift
// fails here, and every failure is a typed ApiError.
import { z } from 'zod';

const API_PREFIX = '/api';

/**
 * The same-origin address of the API path `path` (`/workspaces/…`): `/api<path>`, for what the
 * browser reaches without the client — an event stream, a download link.
 */
export const apiUrl = (path: string): string => `${API_PREFIX}${path}`;

/** Why a request failed: a non-2xx answer, no answer, or an answer not in the contract. */
export const ApiErrorKind = { Http: 'http', Network: 'network', Contract: 'contract' } as const;
export type ApiErrorKind = (typeof ApiErrorKind)[keyof typeof ApiErrorKind];

/** The HTTP methods the client sends. */
export const HttpMethod = {
    Get: 'GET',
    Post: 'POST',
    Patch: 'PATCH',
    Put: 'PUT',
    Delete: 'DELETE',
} as const;
export type HttpMethod = (typeof HttpMethod)[keyof typeof HttpMethod];

/** The HTTP headers the client sets or reads. */
const HttpHeader = {
    Accept: 'Accept',
    ContentType: 'Content-Type',
    RetryAfter: 'Retry-After',
} as const;

const JSON_MEDIA_TYPE = 'application/json';

/** A refusal of one field, from a 400 or 422 body: the zod issue path and code (ADR 0007). */
export interface FieldIssue {
    readonly path: readonly (string | number)[];
    readonly code: string;
}

export interface ApiErrorInit {
    readonly kind: ApiErrorKind;
    readonly status?: number;
    readonly code?: string;
    readonly fieldIssues?: readonly FieldIssue[];
    readonly retryAfterSeconds?: number;
    /** The error answer's body as JSON; undefined when it had none or it was no JSON. */
    readonly body?: unknown;
    readonly cause?: unknown;
}

export class ApiError extends Error {
    /** `http`: a non-2xx answer; `network`: no answer; `contract`: an answer not in the contract. */
    readonly kind: ApiErrorKind;
    /** The HTTP status; undefined when no answer came. */
    readonly status: number | undefined;
    /** The body's `code` as sent; read an auth refusal's with `authErrorCode`, which types it. */
    readonly code: string | undefined;
    readonly fieldIssues: readonly FieldIssue[];
    /** From a `Retry-After` header in seconds. */
    readonly retryAfterSeconds: number | undefined;
    /**
     * The error answer's body as JSON, for what a caller's contract adds to it; undefined when
     * it had none or was no JSON.
     */
    readonly body: unknown;

    constructor(
        request: string,
        { kind, status, code, fieldIssues = [], retryAfterSeconds, body, cause }: ApiErrorInit,
    ) {
        const detail = [status, code].filter((part) => part !== undefined).join(' ');
        super(`${request} failed (${kind}${detail ? `: ${detail}` : ''})`, { cause });
        this.name = 'ApiError';
        this.kind = kind;
        this.status = status;
        this.code = code;
        this.fieldIssues = fieldIssues;
        this.retryAfterSeconds = retryAfterSeconds;
        this.body = body;
    }
}

export interface RequestOptions {
    /** Cancels the request; TanStack Query passes one to every query function. */
    readonly signal?: AbortSignal;
}

export interface ApiClient {
    get<S extends z.ZodType>(
        path: string,
        schema: S,
        options?: RequestOptions,
    ): Promise<z.output<S>>;
    post<S extends z.ZodType>(
        path: string,
        body: unknown,
        schema: S,
        options?: RequestOptions,
    ): Promise<z.output<S>>;
    /**
     * For an answer with no content: only a 204 is one. Any other 2xx (say a 200 HTML page
     * from a proxy or an SPA fallback) is a contract ApiError, so no caller takes it for success.
     */
    post(path: string, body: unknown, schema?: undefined, options?: RequestOptions): Promise<void>;
    /** Changes part of a resource; the answer is parsed with `schema`. */
    patch<S extends z.ZodType>(
        path: string,
        body: unknown,
        schema: S,
        options?: RequestOptions,
    ): Promise<z.output<S>>;
    /** Replaces a resource; the answer is parsed with `schema`. */
    put<S extends z.ZodType>(
        path: string,
        body: unknown,
        schema: S,
        options?: RequestOptions,
    ): Promise<z.output<S>>;
    /** For an answer with no content, as for `post` without a schema (only a 204 is one). */
    put(path: string, body: unknown, schema?: undefined, options?: RequestOptions): Promise<void>;
    /** Deletes a resource: only a 204 is success, as for `post` without a schema. */
    delete(path: string, options?: RequestOptions): Promise<void>;
}

export interface ApiClientOptions {
    /** The browser's fetch by default; tests pass a fake. */
    readonly fetch?: typeof fetch;
    /**
     * How long a request may take, its body included, before it is aborted and fails as a
     * network ApiError, so an API that never answers cannot leave a page waiting forever.
     */
    readonly timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;

/** What an error answer may carry. Anything else in it is ignored. */
const ErrorBody = z.object({
    code: z.string().optional(),
    issues: z
        .array(z.object({ path: z.array(z.union([z.string(), z.number()])), code: z.string() }))
        .optional(),
});

const NOT_JSON = Symbol('not JSON');

const NO_CONTENT = 204;

/** The statuses whose `issues` name refused fields: the API answers a failed check with either. */
const FIELD_ISSUE_STATUSES: readonly number[] = [400, 422];

/** The body as JSON; undefined when empty, NOT_JSON when it does not parse. */
function parseJson(text: string): unknown {
    if (text === '') return undefined;
    try {
        return JSON.parse(text) as unknown;
    } catch {
        return NOT_JSON;
    }
}

/** `Retry-After` in delta-seconds; an HTTP date is ignored. */
function retryAfterSeconds(headers: Headers): number | undefined {
    const value = headers.get(HttpHeader.RetryAfter)?.trim();
    return value && /^\d+$/.test(value) ? Number(value) : undefined;
}

/** An answer, its body read, and the request it answers, e.g. `GET /api/auth/config`. */
interface Answer {
    readonly request: string;
    readonly response: Response;
    readonly text: string;
}

function httpError({ request, response, text }: Answer): ApiError {
    const json = parseJson(text);
    const body = ErrorBody.safeParse(json);
    const { code, issues = [] } = body.success ? body.data : {};
    return new ApiError(request, {
        kind: ApiErrorKind.Http,
        status: response.status,
        code,
        fieldIssues: FIELD_ISSUE_STATUSES.includes(response.status) ? issues : [],
        retryAfterSeconds: retryAfterSeconds(response.headers),
        body: json === NOT_JSON ? undefined : json,
    });
}

/** The body parsed with the schema; anything else is a contract ApiError, never the value. */
function parseAnswer<S extends z.ZodType>(
    { request, response, text }: Answer,
    schema: S,
): z.output<S> {
    const json = parseJson(text);
    const parsed = json === NOT_JSON ? undefined : schema.safeParse(json);
    if (!parsed?.success) {
        throw new ApiError(request, {
            kind: ApiErrorKind.Contract,
            status: response.status,
            cause: parsed?.error,
        });
    }
    return parsed.data;
}

/** Nothing for a 204; any other answer is a contract ApiError. */
function expectNoContent({ request, response }: Answer): undefined {
    if (response.status !== NO_CONTENT) {
        throw new ApiError(request, { kind: ApiErrorKind.Contract, status: response.status });
    }
    return undefined;
}

/**
 * A signal that aborts when the caller's does, with the caller's reason, or once `timeoutMs`
 * have passed, with a TimeoutError; `clear` stops the timer once the request is done.
 */
function requestSignal(
    caller: AbortSignal | undefined,
    timeoutMs: number,
): { readonly signal: AbortSignal; readonly clear: () => void } {
    const controller = new AbortController();
    const onCallerAbort = () => controller.abort(caller?.reason);
    const timer = setTimeout(() => {
        controller.abort(new DOMException(`No answer within ${timeoutMs} ms`, 'TimeoutError'));
    }, timeoutMs);
    if (caller?.aborted) onCallerAbort();
    else caller?.addEventListener('abort', onCallerAbort, { once: true });
    return {
        signal: controller.signal,
        clear: () => {
            clearTimeout(timer);
            caller?.removeEventListener('abort', onCallerAbort);
        },
    };
}

export function createApiClient({
    fetch: fetchPort = (input, init) => globalThis.fetch(input, init),
    timeoutMs = DEFAULT_TIMEOUT_MS,
}: ApiClientOptions = {}): ApiClient {
    /**
     * The 2xx answer, body read; throws ApiError otherwise (a timeout is a network one), and
     * rethrows the caller's cancel as it is.
     */
    async function send(
        method: HttpMethod,
        path: string,
        body: unknown,
        { signal }: RequestOptions = {},
    ): Promise<Answer> {
        const url = apiUrl(path);
        const request = `${method} ${url}`;
        const timed = requestSignal(signal, timeoutMs);
        let response: Response;
        let text: string;
        try {
            response = await fetchPort(url, {
                method,
                credentials: 'same-origin',
                headers: {
                    [HttpHeader.Accept]: JSON_MEDIA_TYPE,
                    ...(body === undefined ? {} : { [HttpHeader.ContentType]: JSON_MEDIA_TYPE }),
                },
                body: body === undefined ? undefined : JSON.stringify(body),
                signal: timed.signal,
            });
            // The body is read here too: a connection that drops mid-body rejects like fetch.
            text = await response.text();
        } catch (error) {
            // A cancel is not a failure: TanStack Query expects the AbortError itself.
            if (signal?.aborted) throw error;
            throw new ApiError(request, { kind: ApiErrorKind.Network, cause: error });
        } finally {
            timed.clear();
        }
        const answer = { request, response, text };
        if (!response.ok) throw httpError(answer);
        return answer;
    }

    function post<S extends z.ZodType>(
        path: string,
        body: unknown,
        schema: S,
        options?: RequestOptions,
    ): Promise<z.output<S>>;
    function post(
        path: string,
        body: unknown,
        schema?: undefined,
        options?: RequestOptions,
    ): Promise<void>;
    async function post(
        path: string,
        body: unknown,
        schema?: z.ZodType,
        options?: RequestOptions,
    ): Promise<unknown> {
        const answer = await send(HttpMethod.Post, path, body, options);
        return schema ? parseAnswer(answer, schema) : expectNoContent(answer);
    }

    function put<S extends z.ZodType>(
        path: string,
        body: unknown,
        schema: S,
        options?: RequestOptions,
    ): Promise<z.output<S>>;
    function put(
        path: string,
        body: unknown,
        schema?: undefined,
        options?: RequestOptions,
    ): Promise<void>;
    // Implemented, not covered by tests (run-templates): the no-content `put`.
    async function put(
        path: string,
        body: unknown,
        schema?: z.ZodType,
        options?: RequestOptions,
    ): Promise<unknown> {
        const answer = await send(HttpMethod.Put, path, body, options);
        return schema ? parseAnswer(answer, schema) : expectNoContent(answer);
    }

    return {
        get: async (path, schema, options) =>
            parseAnswer(await send(HttpMethod.Get, path, undefined, options), schema),
        post,
        patch: async (path, body, schema, options) =>
            parseAnswer(await send(HttpMethod.Patch, path, body, options), schema),
        put,
        delete: async (path, options) =>
            expectNoContent(await send(HttpMethod.Delete, path, undefined, options)),
    };
}
