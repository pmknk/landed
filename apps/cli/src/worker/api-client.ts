import { WorkerHelloAnswer, type WorkerHello } from '@landed/contracts';

/** A request that has not been answered after this long is given up as unreachable. */
const REQUEST_TIMEOUT_MS = 15_000;

/** How a call to the worker API failed, which decides what the worker does next. */
export const WorkerApiFailure = {
    /** 401: the token is invalid, was replaced, or the worker was deleted. Stop. */
    Unauthorized: 'unauthorized',
    /** The network failed, the call timed out, or the API answered 5xx. Retry later. */
    Unavailable: 'unavailable',
    /** Any other answer the worker cannot use (another 4xx, an unexpected body). Stop. */
    Refused: 'refused',
} as const;
export type WorkerApiFailure = (typeof WorkerApiFailure)[keyof typeof WorkerApiFailure];

/** A failed call to the worker API. Its message is one line and never holds the token. */
export class WorkerApiError extends Error {
    override readonly name = 'WorkerApiError';

    constructor(
        readonly failure: WorkerApiFailure,
        message: string,
    ) {
        super(message);
    }
}

/** The message of a network error, with its cause (e.g. `ECONNREFUSED`) when there is one. */
function networkErrorText(error: unknown): string {
    if (!(error instanceof Error)) return String(error);
    if (error.name === 'TimeoutError') return 'no answer in time';
    const cause: unknown = error.cause;
    if (cause instanceof Error) {
        const code = 'code' in cause && typeof cause.code === 'string' ? cause.code : undefined;
        return code ?? cause.message;
    }
    return error.message;
}

/** The `/worker-api` routes, called with the worker's token as a bearer token. */
export class WorkerApiClient {
    constructor(
        private readonly api: string,
        private readonly token: string,
        private readonly userAgent: string,
    ) {}

    /** Says hello: tells the API this worker's host, learns who it is and how often to beat. */
    async hello(hello: WorkerHello, signal: AbortSignal): Promise<WorkerHelloAnswer> {
        const body = await this.post('/worker-api/hello', hello, signal);
        const answer = WorkerHelloAnswer.safeParse(body);
        if (!answer.success) {
            throw new WorkerApiError(
                WorkerApiFailure.Refused,
                'Landed answered the hello with something this worker does not understand.',
            );
        }
        return answer.data;
    }

    /** Tells the API this worker is still connected. */
    async heartbeat(signal: AbortSignal): Promise<void> {
        await this.post('/worker-api/heartbeat', undefined, signal);
    }

    /** POSTs JSON (or nothing) and returns the parsed body, or undefined for an empty one. */
    private async post(path: string, body: unknown, signal: AbortSignal): Promise<unknown> {
        const headers: Record<string, string> = {
            Authorization: `Bearer ${this.token}`,
            'User-Agent': this.userAgent,
        };
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        let response: Response;
        try {
            response = await fetch(`${this.api}${path}`, {
                method: 'POST',
                headers,
                body: body === undefined ? undefined : JSON.stringify(body),
                signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
            });
        } catch (error) {
            if (signal.aborted) throw error;
            throw new WorkerApiError(
                WorkerApiFailure.Unavailable,
                `Cannot reach Landed at ${this.api} (${networkErrorText(error)})`,
            );
        }
        if (response.status === 401) {
            throw new WorkerApiError(
                WorkerApiFailure.Unauthorized,
                'Landed refused the worker token: it is invalid or was replaced. Get a new one on the Workers page of the Landed web app.',
            );
        }
        if (response.status >= 500) {
            throw new WorkerApiError(
                WorkerApiFailure.Unavailable,
                `Landed at ${this.api} is unavailable (HTTP ${response.status})`,
            );
        }
        if (!response.ok) {
            throw new WorkerApiError(
                WorkerApiFailure.Refused,
                `Landed refused ${path} (HTTP ${response.status}).`,
            );
        }
        const text = await response.text();
        if (text === '') return undefined;
        try {
            return JSON.parse(text) as unknown;
        } catch {
            throw new WorkerApiError(
                WorkerApiFailure.Refused,
                `Landed answered ${path} with something that is not JSON.`,
            );
        }
    }
}
