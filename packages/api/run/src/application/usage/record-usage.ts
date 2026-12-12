import type { ClaudeUsage, JobKind, JobLiveUsage, UsageKind, WorkerJob } from '@landed/contracts';
import type { Job } from '../../domain/job/job.aggregate';
import type { RunScope } from '../../domain/ports/run-transaction';
import type { Ticket } from '../../domain/ticket/ticket.aggregate';
import type { UsageRecord } from '../../domain/usage/usage-record';

/** The job kinds that run `claude`: only they have usage. */
export const CLAUDE_JOB_KINDS: readonly JobKind[] = ['agent', 'chat', 'write', 'skillPick'];

/** What a job reported at its end that usage keeps. */
export interface UsageReport {
    readonly costUsd: number | null;
    readonly turns: number | null;
    readonly usage: ClaudeUsage | null;
}

/** What a job was spent on: its kind, whether it is a test run, whether it is on a ticket. */
export function usageKindOf(
    job: { readonly kind: JobKind; readonly testRun: boolean; readonly write: boolean },
    onTicket: boolean,
): UsageKind {
    if (job.kind === 'chat') return 'askAi';
    if (job.kind === 'write' || job.write) return 'helpWrite';
    if (job.testRun) return 'testRun';
    return onTicket ? 'ticketRun' : 'other';
}

/** The kind-relevant facts of a job's payload. */
export const kindFactsOf = (payload: WorkerJob) => ({
    kind: payload.kind,
    testRun: payload.testRun !== null,
    write: payload.testRun?.write != null,
});

/** The model a job asked for, by its alias, when Claude Code named none. */
export function askedModelOf(payload: WorkerJob): string | null {
    return (
        payload.agent?.agent.model ?? payload.chat?.model ?? payload.testRun?.write?.model ?? null
    );
}

/** The model most of the usage went to: the most cost, else the most output. */
function mainModelOf(usage: ClaudeUsage | null): string | null {
    const models = [...(usage?.models ?? [])].sort(
        (a, b) => (b.costUsd ?? 0) - (a.costUsd ?? 0) || b.outputTokens - a.outputTokens,
    );
    return models[0]?.model ?? null;
}

/** Who a job's usage counts for: the person, their name and the project. */
async function attributionOf(
    scope: RunScope,
    job: Job,
    ticket: Ticket | null,
): Promise<{ personId: string | null; personName: string | null; projectId: string | null }> {
    const payload = job.payload;
    let personId: string | null = null;
    let personName: string | null = null;
    let projectId = payload.project?.id ?? null;
    if (ticket !== null) {
        personId = ticket.createdBy;
        personName = ticket.createdByName;
        projectId = ticket.projectId;
    } else if (payload.testRun !== null) {
        const testRun = await scope.testRuns.get(payload.testRun.id);
        personId = testRun?.createdBy ?? null;
        projectId = testRun?.projectId ?? projectId;
    } else if (payload.chat !== null) {
        const conversation = await scope.chats.getConversation(payload.chat.conversationId);
        personId = conversation?.userId ?? null;
    }
    return { personId, personName, projectId };
}

/** The record of `job` with what was measured of it, finished at `finishedAt`. */
async function recordOf(
    scope: RunScope,
    job: Job,
    ticket: Ticket | null,
    measured: Pick<
        UsageRecord,
        'costUsd' | 'turns' | 'claudeCodeCostUsd' | 'priced' | 'partial' | 'authMode'
    > & { usage: ClaudeUsage | JobLiveUsage | null; model: string | null },
    finishedAt: Date,
): Promise<UsageRecord> {
    const payload = job.payload;
    const usage = measured.usage;
    return {
        id: job.id,
        workspaceId: job.workspaceId,
        jobId: job.id,
        kind: usageKindOf(kindFactsOf(payload), ticket !== null),
        ...(await attributionOf(scope, job, ticket)),
        ticketId: ticket === null ? null : (ticket.parent?.ticketId ?? ticket.id),
        step: ticket === null ? null : payload.node.title,
        agentName: payload.agent?.agent.name ?? null,
        workerId: job.workerId,
        model: measured.model ?? job.liveUsage?.model ?? askedModelOf(payload),
        inputTokens: usage?.inputTokens ?? null,
        outputTokens: usage?.outputTokens ?? null,
        cacheWriteTokens: usage?.cacheWriteTokens ?? null,
        cacheReadTokens: usage?.cacheReadTokens ?? null,
        models: usage?.models ?? [],
        costUsd: measured.costUsd,
        claudeCodeCostUsd: measured.claudeCodeCostUsd,
        priced: measured.priced,
        partial: measured.partial,
        authMode: measured.authMode,
        turns: measured.turns,
        startedAt: job.claimedAt ?? job.createdAt,
        finishedAt,
    };
}

/**
 * Keeps a usage record of a job that ran `claude` and reported a cost or tokens, inside the
 * caller's transaction: a ticket's agent run (attributed to a child run's top ticket and the
 * ticket's creator), a test run or "Help me write" (the tester), an "Ask AI" message (the
 * person asking). Anything else is left out. The cost is the worker's, priced from the tokens.
 * A report that comes after the job ended (stopped, lost) replaces the record made from its
 * progress, and keeps the job's end as its time.
 */
export async function recordUsage(
    scope: RunScope,
    job: Job,
    ticket: Ticket | null,
    report: UsageReport,
    now: Date,
): Promise<void> {
    if (!CLAUDE_JOB_KINDS.includes(job.payload.kind)) return;
    if (report.costUsd === null && report.usage === null) return;
    const usage = report.usage;
    const record = await recordOf(
        scope,
        job,
        ticket,
        {
            usage,
            model: mainModelOf(usage),
            costUsd: report.costUsd,
            turns: report.turns,
            claudeCodeCostUsd: usage?.claudeCodeCostUsd ?? null,
            priced: usage?.priced ?? null,
            partial: false,
            authMode: usage?.authMode ?? null,
        },
        job.over ? (job.finishedAt ?? now) : now,
    );
    await scope.usage.save(record);
}

/**
 * Keeps a `partial` usage record of a job that ended without the worker's report (lost, or
 * stopped by Landed) from the usage it last reported while running, inside the caller's
 * transaction. Nothing is kept when it reported none, or when the job already has a record.
 * Call it right after the job ended.
 */
export async function recordPartialUsage(scope: RunScope, job: Job, now: Date): Promise<void> {
    const live = job.liveUsage;
    if (!CLAUDE_JOB_KINDS.includes(job.payload.kind) || live === null) return;
    const ticket = await scope.tickets.get(job.workspaceId, job.ticketId);
    const record = await recordOf(
        scope,
        job,
        ticket,
        {
            usage: live,
            model: live.model,
            costUsd: live.costUsd,
            turns: live.turns,
            claudeCodeCostUsd: null,
            priced: live.priced,
            partial: true,
            authMode: live.authMode,
        },
        job.finishedAt ?? now,
    );
    await scope.usage.save(record);
}
