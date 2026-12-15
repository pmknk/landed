import {
    JobKind,
    ChatFinish,
    GLOBAL_SCAN_DATA,
    GlobalScan,
    PR_STATUS_DATA,
    PrStatusResult,
    REPO_SCAN_DATA,
    REPO_WRITE_DATA,
    RepoScan,
    RepoWriteResult,
    TestRunKind,
    type McpToolInfo,
    CI_POLL_OUTPUT,
    JobFailInput,
    JobFinishInput,
    JobProgressInput,
    JobQuestionInput,
    JobState,
    missingFieldsOf,
    nodeOutputs,
    PipelineNodeKind,
    type JobFinishAnswer,
    type JobQuestionAnswer,
    type WorkerJobState,
} from '@landed/contracts';
import type { Job } from '../../domain/job/job.aggregate';
import type { JobRepository } from '../../domain/ports/job.repository';
import type { RunScope, RunTransaction } from '../../domain/ports/run-transaction';
import type { SkillIndexSink } from '../../domain/ports/skill-index-sink';
import type { McpServerTests } from '../../domain/ports/mcp-server-tests';
import type { TestRun } from '../../domain/test-run/test-run.aggregate';
import { JobOver } from '../../domain/run.errors';
import type { Ticket } from '../../domain/ticket/ticket.aggregate';
import { reportedWorktree } from '../../domain/ticket-worktree/ticket-worktree';
import { onChatOf } from '../chat/chat-jobs';
import { advance, type EngineDeps } from '../engine/carry-out';
import { finishedWith, onTestRunOf } from '../test-runs/test-run-jobs';
import { recordUsage, type UsageReport } from '../usage/record-usage';
import { jobOfWorker, jobStateOf, type CallingWorker } from './worker-job-access';

type Deps = EngineDeps & { transaction: RunTransaction; jobs: JobRepository };

/**
 * What Landed does after a library job changed a place: read a repository's main branch again
 * (a change was merged), or a worker machine's `~/.claude` (it was written).
 */
export interface IndexFollowUps {
    rescanRepository(workspaceId: string, repositoryId: string): Promise<void>;
    rescanWorker(workspaceId: string, workerId: string): Promise<void>;
    /**
     * A machine's `~/.claude` as the worker read it right after writing it: kept as its index
     * at once (only for a worker that shows its machine's items).
     */
    machineScanned?(workspaceId: string, workerId: string, scan: GlobalScan): Promise<void>;
}

/**
 * What a finish or failure answers inside its transaction when the job was already over: the
 * usage it carried is kept (see `keepLateUsage`), then the worker hears `JobOver`.
 */
const LATE = Symbol('late');

/**
 * A job stopped by Landed or lost reports its end anyway (the worker sends what it measured,
 * or comes back online): its usage replaces the `partial` record made from its progress. A
 * job that finished or failed already keeps its record.
 */
async function keepLateUsage(
    scope: RunScope,
    job: Job,
    ticket: Ticket | null,
    report: UsageReport,
    now: Date,
): Promise<typeof LATE> {
    if (job.state === JobState.enum.cancelled || job.state === JobState.enum.lost) {
        await recordUsage(scope, job, ticket, report, now);
    }
    return LATE;
}

/** Runs `work` on the worker's job and its ticket under the ticket's lock. */
async function onJob<T>(
    deps: Deps,
    worker: CallingWorker,
    jobId: string,
    work: (scope: RunScope, job: Job, ticket: Ticket | null) => Promise<T>,
): Promise<T> {
    const found = await jobOfWorker(deps.jobs, worker, jobId);
    return deps.transaction.runLocked(`ticket:${found.ticketId}`, async (scope) => {
        const job = await jobOfWorker(scope.jobs, worker, jobId);
        const ticket = await scope.tickets.get(job.workspaceId, job.ticketId);
        return work(scope, job, ticket);
    });
}

/** The ticket a child run (or a child of one) was started from; the ticket itself otherwise. */
async function topTicketOf(scope: RunScope, ticket: Ticket): Promise<Ticket> {
    let current = ticket;
    for (let depth = 0; depth < 10 && current.parent !== null; depth += 1) {
        const parent = await scope.tickets.get(current.workspaceId, current.parent.ticketId);
        if (parent === null) break;
        current = parent;
    }
    return current;
}

/** `GET /worker-api/jobs/:jobId`: where the worker's job is, and the answer it waits for. */
export class GetJobState {
    constructor(private readonly deps: { jobs: JobRepository }) {}

    async execute(input: { worker: CallingWorker; jobId: string }): Promise<WorkerJobState> {
        return jobStateOf(await jobOfWorker(this.deps.jobs, input.worker, input.jobId));
    }
}

/**
 * The worker is still at its job. The answer says where the job is: a job that is over (its
 * ticket was stopped) is answered as it is, so the worker stops it.
 */
export class HeartbeatJob {
    constructor(private readonly deps: Deps) {}

    execute(input: { worker: CallingWorker; jobId: string }): Promise<WorkerJobState> {
        return onJob(this.deps, input.worker, input.jobId, async (scope, job) => {
            if (!job.over) {
                job.beat(this.deps.clock.now());
                await scope.jobs.save(job);
            }
            return jobStateOf(job);
        });
    }
}

/**
 * Log lines, a status line and what happened inside an agent's run (milestones, checks), which
 * is kept on the block's run; a job that is over is refused with `JobOver`.
 */
export class ReportJobProgress {
    constructor(private readonly deps: Deps) {}

    execute(input: {
        worker: CallingWorker;
        jobId: string;
        progress: JobProgressInput;
    }): Promise<void> {
        const progress = JobProgressInput.parse(input.progress);
        return onJob(this.deps, input.worker, input.jobId, async (scope, job, ticket) => {
            job.report(progress.lines, progress.statusLine, this.deps.clock.now());
            job.reportUsage(progress.usage);
            job.noteSession(progress.sessionId);
            await scope.jobs.save(job);
            if (ticket !== null && progress.workspace !== undefined && job.workerId !== null) {
                // A child run works in its parent's folder: the record is the top ticket's.
                const owner = await topTicketOf(scope, ticket);
                const previous = await scope.worktrees.get(owner.id);
                await scope.worktrees.save(
                    reportedWorktree(
                        previous,
                        {
                            ticketId: owner.id,
                            workspaceId: owner.workspaceId,
                            workerId: job.workerId,
                            now: this.deps.clock.now(),
                        },
                        progress.workspace,
                    ),
                );
            }
            await onTestRunOf(scope, job, (testRun) => testRun.addEvents(progress.events));
            await onChatOf(scope, job, (message) =>
                message.stream(progress.chat, progress.statusLine),
            );
            if (ticket !== null && progress.events.length > 0) {
                await advance(
                    scope,
                    ticket,
                    { type: 'jobEvents', runId: job.runId, events: progress.events },
                    this.deps,
                );
            }
        });
    }
}

/**
 * The agent asks a person ("Ask a person"): the question goes to the Inbox, the job and the
 * ticket wait for the answer. Its id is the Inbox item's, which the answer on the job names.
 */
export class AskQuestion {
    constructor(private readonly deps: Deps) {}

    execute(input: {
        worker: CallingWorker;
        jobId: string;
        question: JobQuestionInput;
    }): Promise<JobQuestionAnswer> {
        const question = JobQuestionInput.parse(input.question);
        return onJob(this.deps, input.worker, input.jobId, async (scope, job, ticket) => {
            if (job.over) throw new JobOver();
            const now = this.deps.clock.now();
            // A chat's agent asks its person in the chat itself, never through the Inbox.
            const chatQuestionId = this.deps.ids.next();
            const inChat = await onChatOf(scope, job, (message, conversation) => {
                message.ask({
                    id: chatQuestionId,
                    text: question.question,
                    suggestions: question.suggestions,
                    askedAt: now.toISOString(),
                    answer: null,
                    answeredAt: null,
                });
                conversation.touch(conversation.workerId, now);
            });
            if (inChat) {
                job.ask(
                    {
                        id: chatQuestionId,
                        text: question.question,
                        suggestions: question.suggestions,
                        askedAt: now.toISOString(),
                    },
                    question.sessionId,
                    now,
                );
                await scope.jobs.save(job);
                return { questionId: chatQuestionId };
            }
            if (ticket === null) throw new JobOver();
            const { ignored, openedItems } = await advance(
                scope,
                ticket,
                {
                    type: 'jobAsked',
                    runId: job.runId,
                    question: question.question,
                    suggestions: question.suggestions,
                },
                this.deps,
            );
            const item = openedItems[0];
            if (ignored || item === undefined) throw new JobOver();
            job.ask(
                {
                    id: item.id,
                    text: question.question,
                    suggestions: question.suggestions,
                    askedAt: now.toISOString(),
                },
                question.sessionId,
                now,
            );
            await scope.jobs.save(job);
            return { questionId: item.id };
        });
    }
}

/**
 * The job finished with one of the block's outputs. An output the block does not have, or one
 * without all its fields, is a failed attempt: the answer says so, and the ticket is stuck (an
 * agent) or takes the Failed output (a library block).
 */
export class FinishJob {
    constructor(
        private readonly deps: Deps & {
            skillIndex?: SkillIndexSink;
            followUps?: () => IndexFollowUps;
            mcpServerTests?: McpServerTests;
        },
    ) {}

    async execute(input: {
        worker: CallingWorker;
        jobId: string;
        finish: JobFinishInput;
    }): Promise<JobFinishAnswer> {
        const finish = JobFinishInput.parse(input.finish);
        const seen: { testRun: TestRun | null } = { testRun: null };
        const answer = await this.finishInScope(input, finish, (testRun) => {
            seen.testRun = testRun;
        });
        if (seen.testRun !== null) {
            await this.recordScan(seen.testRun, finish);
            await recordMcpServerTest(this.deps, seen.testRun, {
                tools: finishedWith(finish.output, finish.data).tools,
            });
        }
        return answer;
    }

    /**
     * A finished library job goes to the library: a scan to the index, a repository write and
     * a pull requests' read to the record of changes (a merge reads the main branch again).
     * A job with no usable data changes nothing.
     */
    private async recordScan(testRun: TestRun, finish: ReturnType<typeof JobFinishInput.parse>) {
        const sink = this.deps.skillIndex;
        if (sink === undefined) return;
        const request = testRun.request;
        if (request.kind === TestRunKind.enum.scanRepo) {
            const scan = RepoScan.safeParse(finish.data[REPO_SCAN_DATA]);
            if (scan.success) {
                await sink.recordRepoScan(testRun.workspaceId, request.repositoryId, scan.data);
            }
        }
        if (request.kind === TestRunKind.enum.scanGlobal) {
            const scan = GlobalScan.safeParse(finish.data[GLOBAL_SCAN_DATA]);
            if (scan.success) {
                await sink.recordGlobalScan(testRun.workspaceId, request.workerId, scan.data);
            }
        }
        if (request.kind === TestRunKind.enum.writeRepo) {
            const result = RepoWriteResult.safeParse(finish.data[REPO_WRITE_DATA]);
            if (result.success) {
                await sink.recordRepoWrite(
                    testRun.workspaceId,
                    request.repositoryId,
                    request.workerId,
                    result.data,
                    request.write.title,
                );
            }
        }
        if (request.kind === TestRunKind.enum.writeGlobal) {
            const followUps = this.deps.followUps?.();
            const scan = GlobalScan.safeParse(finish.data[GLOBAL_SCAN_DATA]);
            if (scan.success && followUps?.machineScanned !== undefined) {
                await followUps.machineScanned(testRun.workspaceId, request.workerId, scan.data);
            } else {
                await followUps?.rescanWorker(testRun.workspaceId, request.workerId);
            }
        }
        if (request.kind === TestRunKind.enum.prStatus) {
            const result = PrStatusResult.safeParse(finish.data[PR_STATUS_DATA]);
            if (result.success) {
                const { merged } = await sink.recordPrStatus(
                    testRun.workspaceId,
                    request.repositoryId,
                    result.data.prs,
                );
                if (merged) {
                    await this.deps
                        .followUps?.()
                        .rescanRepository(testRun.workspaceId, request.repositoryId);
                }
            }
        }
    }

    /** A finished `removeWorktree` job: the ticket's folder is gone. */
    private async noteRemoval(scope: RunScope, job: Job, now: Date): Promise<void> {
        const testRunId = job.payload.testRun?.id;
        if (job.payload.kind !== 'removeWorktree' || testRunId === undefined) return;
        const testRun = await scope.testRuns.get(testRunId);
        if (testRun?.request.kind !== TestRunKind.enum.removeWorktree) return;
        const record = await scope.worktrees.get(testRun.request.ticketId);
        if (record === null || record.removedAt !== null) return;
        await scope.worktrees.save({ ...record, removedAt: now });
    }

    private async finishInScope(
        input: { worker: CallingWorker; jobId: string },
        finish: ReturnType<typeof JobFinishInput.parse>,
        onTestRun: (testRun: TestRun) => void,
    ): Promise<JobFinishAnswer> {
        const answer = await onJob(
            this.deps,
            input.worker,
            input.jobId,
            async (scope, job, ticket) => {
                if (job.over) {
                    return keepLateUsage(scope, job, ticket, finish, this.deps.clock.now());
                }
                const now = this.deps.clock.now();
                job.finish(now);
                await scope.jobs.save(job);
                await recordUsage(scope, job, ticket, finish, now);
                const tested = await onTestRunOf(scope, job, (testRun) => {
                    testRun.finish(
                        {
                            ...finishedWith(finish.output, finish.data),
                            costUsd: finish.costUsd,
                            turns: finish.turns,
                        },
                        now,
                    );
                    onTestRun(testRun);
                });
                if (tested) {
                    await this.noteRemoval(scope, job, now);
                    return { accepted: true, unknownOutput: false, missingFields: [] };
                }
                const answered = ChatFinish.safeParse(finish.data);
                const chatted = await onChatOf(scope, job, (message, conversation) => {
                    message.finish(
                        {
                            ...(answered.success ? answered.data : {}),
                            costUsd: finish.costUsd,
                            turns: finish.turns,
                            sessionId: finish.sessionId,
                        },
                        now,
                    );
                    conversation.spend(finish.costUsd, now);
                });
                if (chatted) {
                    return { accepted: answered.success, unknownOutput: false, missingFields: [] };
                }
                const node = ticket?.runGraph.nodes.find(({ id }) => id === job.payload.node.id);
                // A Wait block's poll answers with the runs it saw, and its merge of sub-tickets
                // with what it merged, not with one of its outputs.
                const poll =
                    node?.kind === PipelineNodeKind.enum.wait &&
                    (finish.output === CI_POLL_OUTPUT ||
                        job.payload.kind === JobKind.enum.mergeSubTickets);
                const output =
                    node === undefined || ticket === null || poll
                        ? undefined
                        : nodeOutputs(node, ticket.catalog).find(
                              ({ key }) => key === finish.output,
                          );
                const missingFields =
                    output === undefined ? [] : missingFieldsOf(output, finish.data);
                if (ticket !== null) {
                    await advance(
                        scope,
                        ticket,
                        {
                            type: 'jobFinished',
                            runId: job.runId,
                            output: finish.output,
                            data: finish.data,
                            costUsd: finish.costUsd,
                            turns: finish.turns,
                            sessionId: finish.sessionId,
                            notes: finish.notes,
                            repoChanges: finish.repoChanges,
                        },
                        this.deps,
                    );
                }
                return {
                    accepted: poll || (output !== undefined && missingFields.length === 0),
                    unknownOutput: !poll && output === undefined,
                    missingFields,
                };
            },
        );
        if (answer === LATE) throw new JobOver();
        return answer;
    }
}

/**
 * A "Test connection" of a library MCP server is over: the tools it listed (without their
 * input schemas), or why it failed, go to the server. Any other test run changes nothing.
 */
async function recordMcpServerTest(
    deps: { mcpServerTests?: McpServerTests; clock: { now(): Date } },
    testRun: TestRun,
    result: { tools: readonly McpToolInfo[] | null } | { error: string },
): Promise<void> {
    const request = testRun.request;
    if (request.kind !== TestRunKind.enum.listTools || request.mcpServerId === null) return;
    const at = deps.clock.now();
    const tests = deps.mcpServerTests;
    if (tests === undefined) return;
    if ('error' in result) {
        await tests.record(testRun.workspaceId, request.mcpServerId, at, { error: result.error });
        return;
    }
    if (result.tools === null) {
        await tests.record(testRun.workspaceId, request.mcpServerId, at, {
            error: 'The worker did not list any tools.',
        });
        return;
    }
    await tests.record(testRun.workspaceId, request.mcpServerId, at, {
        tools: result.tools.map((tool) => ({
            name: tool.name.slice(0, 200),
            description: tool.description.slice(0, 4_000),
            annotations: tool.annotations,
        })),
    });
}

/** The job could not run: an agent's ticket is stuck, a library block takes its Failed output. */
export class FailJob {
    constructor(private readonly deps: Deps & { mcpServerTests?: McpServerTests }) {}

    async execute(input: {
        worker: CallingWorker;
        jobId: string;
        failure: JobFailInput;
    }): Promise<void> {
        const failure = JobFailInput.parse(input.failure);
        const failedTest: { testRun: TestRun | null } = { testRun: null };
        const answer = await onJob(
            this.deps,
            input.worker,
            input.jobId,
            async (scope, job, ticket) => {
                if (job.over) {
                    return keepLateUsage(scope, job, ticket, failure, this.deps.clock.now());
                }
                const now = this.deps.clock.now();
                job.fail(now);
                await scope.jobs.save(job);
                await recordUsage(scope, job, ticket, failure, now);
                await onTestRunOf(scope, job, (testRun) => {
                    testRun.fail(
                        { error: failure.error, costUsd: failure.costUsd, turns: failure.turns },
                        now,
                    );
                    failedTest.testRun = testRun;
                });
                await onChatOf(scope, job, (message, conversation) => {
                    message.fail(
                        {
                            error: failure.error,
                            costUsd: failure.costUsd,
                            turns: failure.turns,
                            sessionId: failure.sessionId,
                        },
                        now,
                    );
                    conversation.spend(failure.costUsd, now);
                });
                if (ticket !== null) {
                    await advance(
                        scope,
                        ticket,
                        {
                            type: 'jobFailed',
                            runId: job.runId,
                            error: failure.error,
                            costUsd: failure.costUsd,
                            turns: failure.turns,
                            sessionId: failure.sessionId,
                            invalidOutput: failure.invalidOutput,
                            repoChanges: failure.repoChanges,
                        },
                        this.deps,
                    );
                }
                return undefined;
            },
        );
        if (answer === LATE) throw new JobOver();
        if (failedTest.testRun !== null) {
            await recordMcpServerTest(this.deps, failedTest.testRun, { error: failure.error });
        }
    }
}
