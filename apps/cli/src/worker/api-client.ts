import { createHash } from 'node:crypto';
import {
    ConductorToolAnswer,
    ChatSuggestionCheck,
    ProposalCheck,
    ChildRunStarted,
    ChildRunState,
    CreateSubTicketsAnswer,
    UpdateTicketToolAnswer,
    type UpdateTicketToolInput,
    type CreateSubTicketsInput,
    JobFinishAnswer,
    JobMemoryAnswer,
    JobMemoryContext,
    JobQuestionAnswer,
    WorkerHelloAnswer,
    WorkerJob,
    WorkerJobState,
    WorkerPagesSyncAnswer,
    WorkerMcpRequests,
    LONG_POLL_HEADER,
    TestToolAnswer,
    type WorkerMachineTestsReport,
    type ClaimJobInput,
    type WorkerMcpReport,
    type ChatSuggestionCheckInput,
    type JobFailInput,
    type JobFinishInput,
    type JobMemorySaveInput,
    type JobProgressInput,
    type JobQuestionInput,
    type RunLogReport,
    type StartChildRunInput,
    type WorkerHeartbeat,
    type WorkerHello,
    type WorkerPageBundle,
    type WorkerPagesSync,
} from '@landed/contracts';
import { z } from 'zod';

const MachineTestsAnswer = z.object({ recorded: z.number(), skipped: z.array(z.string()) });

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
    /** 404 or 409 on a job: it is over, or no longer this worker's. Stop working on it. */
    JobOver: 'job-over',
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

    /** Tells the API this worker is still connected, and what it has now. */
    async heartbeat(abilities: WorkerHeartbeat, signal: AbortSignal): Promise<void> {
        await this.post('/worker-api/heartbeat', abilities, signal);
    }

    /** Tells what it found for pages; learns which copies Landed wants and its repositories. */
    async syncPages(sync: WorkerPagesSync, signal: AbortSignal): Promise<WorkerPagesSyncAnswer> {
        const body = await this.post('/worker-api/pages/sync', sync, signal);
        return this.parse(WorkerPagesSyncAnswer, body, 'the pages sync');
    }

    /** Sends one page folder's files. */
    async sendPageBundle(bundle: WorkerPageBundle, signal: AbortSignal): Promise<void> {
        await this.post('/worker-api/pages/bundle', bundle, signal);
    }

    /**
     * What Landed wants, held open by Landed up to `waitSeconds` until a person asks for
     * something; `held` says whether Landed did (an older API answers at once without it).
     */
    async mcpRequestsHeld(
        signal: AbortSignal,
        waitSeconds: number,
    ): Promise<{ requests: WorkerMcpRequests; held: boolean }> {
        const path =
            waitSeconds > 0
                ? `/worker-api/mcp-servers/requests?waitSeconds=${waitSeconds}`
                : '/worker-api/mcp-servers/requests';
        const response = await this.request('GET', path, undefined, signal, waitSeconds);
        const held = response.headers.get(LONG_POLL_HEADER) === '1';
        const body = await this.bodyOf(response, path);
        return { requests: this.parse(WorkerMcpRequests, body, 'the MCP requests'), held };
    }

    /** Reports this machine's Claude Code MCP servers: names, scopes, transports, tools. */
    async reportMcp(report: WorkerMcpReport, signal: AbortSignal): Promise<void> {
        await this.post('/worker-api/mcp-servers/report', report, signal);
    }

    /** The next job of this worker, or null when there is nothing to do. */
    async claimJob(signal: AbortSignal, childRunId?: string): Promise<WorkerJob | null> {
        const body = await this.post(
            '/worker-api/jobs/claim',
            childRunId === undefined ? {} : { childRunId },
            signal,
        );
        return body === undefined ? null : this.parse(WorkerJob, body, 'the job');
    }

    /**
     * The next job, held open by Landed up to `waitSeconds` until one is queued for this worker
     * (only light jobs with `lightOnly`). `held` says whether Landed held it: an older API
     * answers at once, and the worker then waits `JOB_POLL_SECONDS` itself.
     */
    async claimJobHeld(
        signal: AbortSignal,
        options: { readonly waitSeconds: number; readonly lightOnly: boolean },
    ): Promise<{ job: WorkerJob | null; held: boolean }> {
        const path = '/worker-api/jobs/claim';
        const input: ClaimJobInput = { waitSeconds: options.waitSeconds };
        if (options.lightOnly) input.lightOnly = true;
        const response = await this.request('POST', path, input, signal, options.waitSeconds);
        const held = response.headers.get(LONG_POLL_HEADER) === '1';
        const body = await this.bodyOf(response, path);
        return { job: body === undefined ? null : this.parse(WorkerJob, body, 'the job'), held };
    }

    /** The job's agent called a sub-pipeline as a tool: Landed starts it as a child run. */
    async startChildRun(
        jobId: string,
        child: StartChildRunInput,
        signal: AbortSignal,
    ): Promise<ChildRunStarted> {
        const body = await this.post(`/worker-api/jobs/${jobId}/child-runs`, child, signal);
        return this.parse(ChildRunStarted, body, 'the child run');
    }

    /** Where a child run is. */
    async childRun(childRunId: string, signal: AbortSignal): Promise<ChildRunState> {
        const body = await this.call(
            'GET',
            `/worker-api/child-runs/${childRunId}`,
            undefined,
            signal,
        );
        return this.parse(ChildRunState, body, 'the child run');
    }

    /** Stops a child run the agent gave up waiting for. */
    async stopChildRun(childRunId: string, signal: AbortSignal): Promise<ChildRunState> {
        const body = await this.post(`/worker-api/child-runs/${childRunId}/stop`, {}, signal);
        return this.parse(ChildRunState, body, 'the child run');
    }

    /** Where a job is: whether it was stopped, and the answer it waits for. */
    async jobState(jobId: string, signal: AbortSignal): Promise<WorkerJobState> {
        const body = await this.call('GET', `/worker-api/jobs/${jobId}`, undefined, signal);
        return this.parse(WorkerJobState, body, 'the job state');
    }

    /**
     * A read-only Landed tool of a running `chat` job: `GET /worker-api/jobs/:jobId/chat/<path>`
     * (`path` with its parts already encoded), as the person who sent the message sees it.
     */
    async chatRead(jobId: string, path: string, signal: AbortSignal): Promise<unknown> {
        return this.call('GET', `/worker-api/jobs/${jobId}/chat/${path}`, undefined, signal);
    }

    /** Asks Landed to check a suggestion of a running `chat` job before it is recorded. */
    async chatCheck(
        jobId: string,
        input: ChatSuggestionCheckInput,
        signal: AbortSignal,
    ): Promise<ChatSuggestionCheck> {
        const body = await this.post(
            `/worker-api/jobs/${jobId}/chat/suggestions/check`,
            input,
            signal,
        );
        return this.parse(ChatSuggestionCheck, body, 'the suggestion check');
    }

    /**
     * Asks Landed to check a proposal of a running `chat` job before it is recorded: what its
     * card shows, whether the person may apply it, a confirm, auto-apply, Undo.
     */
    async chatProposalCheck(
        jobId: string,
        input: ChatSuggestionCheckInput,
        signal: AbortSignal,
    ): Promise<ProposalCheck> {
        const body = await this.post(
            `/worker-api/jobs/${jobId}/chat/proposals/check`,
            input,
            signal,
        );
        return this.parse(ProposalCheck, body, 'the proposal check');
    }

    /** What an agent job starts with of memory. */
    async memoryContext(jobId: string, signal: AbortSignal): Promise<JobMemoryContext> {
        const body = await this.call('GET', `/worker-api/jobs/${jobId}/memory`, undefined, signal);
        return this.parse(JobMemoryContext, body, 'the memory');
    }

    /** `read_memory` / `search_memory` for an agent job. */
    async memoryLookup(
        jobId: string,
        what: 'read' | 'search',
        text: string,
        signal: AbortSignal,
    ): Promise<JobMemoryAnswer> {
        const query = new URLSearchParams(what === 'read' ? { name: text } : { query: text });
        const body = await this.call(
            'GET',
            `/worker-api/jobs/${jobId}/memory/${what}?${query.toString()}`,
            undefined,
            signal,
        );
        return this.parse(JobMemoryAnswer, body, 'the memory');
    }

    /** `save_memory` for an agent job. */
    async saveMemory(
        jobId: string,
        input: JobMemorySaveInput,
        signal: AbortSignal,
    ): Promise<JobMemoryAnswer> {
        const body = await this.post(`/worker-api/jobs/${jobId}/memory`, input, signal);
        return this.parse(JobMemoryAnswer, body, 'the memory');
    }

    /** `create_sub_tickets` for an agent job that may split its ticket. */
    async createSubTickets(
        jobId: string,
        input: CreateSubTicketsInput,
        signal: AbortSignal,
    ): Promise<CreateSubTicketsAnswer> {
        const body = await this.post(`/worker-api/jobs/${jobId}/sub-tickets`, input, signal);
        return this.parse(CreateSubTicketsAnswer, body, 'the sub-tickets');
    }

    /** `update_ticket` for an agent job whose block may update its ticket. */
    async updateTicket(
        jobId: string,
        input: UpdateTicketToolInput,
        signal: AbortSignal,
    ): Promise<UpdateTicketToolAnswer> {
        const body = await this.post(`/worker-api/jobs/${jobId}/ticket`, input, signal);
        return this.parse(UpdateTicketToolAnswer, body, 'the ticket update');
    }

    /** A test tool of a running job (contracts `testing/test-tools.ts`). */
    async testTool(
        jobId: string,
        tool: string,
        args: unknown,
        signal: AbortSignal,
    ): Promise<TestToolAnswer> {
        const body = await this.post(`/worker-api/jobs/${jobId}/tests/${tool}`, args, signal);
        return this.parse(TestToolAnswer, body, 'the test tool');
    }

    /** A Conductor tool of a running Planner turn (`chat` job with `conductor`). */
    async conductorTool(
        jobId: string,
        tool: string,
        args: unknown,
        signal: AbortSignal,
    ): Promise<ConductorToolAnswer> {
        const body = await this.post(`/worker-api/jobs/${jobId}/conductor/${tool}`, args, signal);
        return this.parse(ConductorToolAnswer, body, 'the Conductor tool');
    }

    /** This machine's tests (`~/.landed/tests`), as they are now. */
    async reportMachineTests(
        report: WorkerMachineTestsReport,
        signal: AbortSignal,
    ): Promise<{ recorded: number; skipped: string[] }> {
        const body = await this.post('/worker-api/tests/machine', report, signal);
        return this.parse(MachineTestsAnswer, body, 'the machine tests');
    }

    /** Tells the API the job is still at work; the answer says whether it was stopped. */
    async jobHeartbeat(jobId: string, signal: AbortSignal): Promise<WorkerJobState> {
        const body = await this.post(`/worker-api/jobs/${jobId}/heartbeat`, undefined, signal);
        return this.parse(WorkerJobState, body, 'the job heartbeat');
    }

    /** Log lines, with secrets masked, and the status line. */
    async jobProgress(
        jobId: string,
        progress: JobProgressInput,
        signal: AbortSignal,
    ): Promise<void> {
        await this.post(`/worker-api/jobs/${jobId}/progress`, progress, signal);
    }

    /** Entries of the job's run log (masked), and once what the job started with. */
    async jobRunLog(jobId: string, report: RunLogReport, signal: AbortSignal): Promise<void> {
        await this.post(`/worker-api/jobs/${jobId}/run-log`, report, signal);
    }

    /** The agent asks a person; the answer arrives later on the job's state. */
    async askQuestion(
        jobId: string,
        question: JobQuestionInput,
        signal: AbortSignal,
    ): Promise<JobQuestionAnswer> {
        const body = await this.post(`/worker-api/jobs/${jobId}/questions`, question, signal);
        return this.parse(JobQuestionAnswer, body, 'the question');
    }

    async finishJob(
        jobId: string,
        finish: JobFinishInput,
        signal: AbortSignal,
    ): Promise<JobFinishAnswer> {
        const body = await this.post(`/worker-api/jobs/${jobId}/finish`, finish, signal);
        return this.parse(JobFinishAnswer, body, 'the finish');
    }

    async failJob(jobId: string, failure: JobFailInput, signal: AbortSignal): Promise<void> {
        await this.post(`/worker-api/jobs/${jobId}/fail`, failure, signal);
    }

    /** A binary file of a Landed skill, by its SHA-256, checked against it. */
    async skillBlob(sha256: string, signal: AbortSignal): Promise<Uint8Array> {
        const response = await this.request(
            'GET',
            `/worker-api/skill-blobs/${sha256}`,
            undefined,
            signal,
        );
        const bytes = new Uint8Array(await response.arrayBuffer());
        const digest = createHash('sha256').update(bytes).digest('hex');
        if (digest !== sha256) {
            throw new WorkerApiError(
                WorkerApiFailure.Refused,
                `Landed sent a skill file that does not match its checksum (${sha256.slice(0, 12)}).`,
            );
        }
        return bytes;
    }

    private parse<T extends z.ZodType>(schema: T, body: unknown, what: string): z.output<T> {
        const parsed = schema.safeParse(body);
        if (!parsed.success) {
            throw new WorkerApiError(
                WorkerApiFailure.Refused,
                `Landed answered ${what} with something this worker does not understand.`,
            );
        }
        return parsed.data;
    }

    private post(path: string, body: unknown, signal: AbortSignal): Promise<unknown> {
        return this.call('POST', path, body, signal);
    }

    /** Sends JSON (or nothing) and returns the parsed body, or undefined for an empty one. */
    private async call(
        method: 'GET' | 'POST',
        path: string,
        body: unknown,
        signal: AbortSignal,
    ): Promise<unknown> {
        return this.bodyOf(await this.request(method, path, body, signal), path);
    }

    /** The parsed JSON body of an answer, or undefined for an empty one. */
    private async bodyOf(response: Response, path: string): Promise<unknown> {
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

    /**
     * Sends JSON (or nothing); a refusal or an unreachable Landed is thrown. A request Landed may
     * hold open (`heldSeconds`) gets that much longer before it is given up.
     */
    private async request(
        method: 'GET' | 'POST',
        path: string,
        body: unknown,
        signal: AbortSignal,
        heldSeconds = 0,
    ): Promise<Response> {
        const headers: Record<string, string> = {
            Authorization: `Bearer ${this.token}`,
            'User-Agent': this.userAgent,
        };
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        let response: Response;
        try {
            response = await fetch(`${this.api}${path}`, {
                method,
                headers,
                body: body === undefined ? undefined : JSON.stringify(body),
                signal: AbortSignal.any([
                    signal,
                    AbortSignal.timeout(REQUEST_TIMEOUT_MS + heldSeconds * 1000),
                ]),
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
        if (path.startsWith('/worker-api/jobs/') && [404, 409].includes(response.status)) {
            throw new WorkerApiError(
                WorkerApiFailure.JobOver,
                "The job is over: it was stopped, or it is no longer this worker's.",
            );
        }
        if (!response.ok) {
            throw new WorkerApiError(
                WorkerApiFailure.Refused,
                `Landed refused ${path} (HTTP ${response.status}).`,
            );
        }
        return response;
    }
}
