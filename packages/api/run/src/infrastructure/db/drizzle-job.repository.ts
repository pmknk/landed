import {
    JobAnswer,
    JobLiveUsage,
    JobNeeds,
    JobState,
    QuestionSuggestion,
    WorkerJob,
} from '@landed/contracts';
import { and, asc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { Job, type JobQuestion } from '../../domain/job/job.aggregate';
import type { ClaimingWorker, JobRepository } from '../../domain/ports/job.repository';
import type { RunDatabase } from './database';
import { jobs } from './schema';

type JobRow = typeof jobs.$inferSelect;

const StoredQuestion = z.object({
    id: z.uuid(),
    text: z.string(),
    suggestions: z.array(QuestionSuggestion),
    askedAt: z.iso.datetime(),
});

/** The usage a running job last reported; a row that does not read as one counts as none. */
function liveUsageOf(stored: unknown): JobLiveUsage | null {
    if (stored === null) return null;
    const parsed = JobLiveUsage.safeParse(stored);
    return parsed.success ? parsed.data : null;
}

function toDomain(row: JobRow): Job {
    const question: JobQuestion | null =
        row.question === null ? null : StoredQuestion.parse(row.question);
    return Job.restore({
        id: row.id,
        workspaceId: row.workspaceId,
        ticketId: row.ticketId,
        workerId: row.workerId,
        runId: row.runId,
        payload: WorkerJob.parse(row.payload),
        needs: JobNeeds.parse(row.needs),
        state: JobState.parse(row.state),
        statusLine: row.statusLine,
        log: row.log,
        question,
        answer: row.answer === null ? null : JobAnswer.parse(row.answer),
        sessionId: row.sessionId,
        liveUsage: liveUsageOf(row.liveUsage),
        createdAt: row.createdAt,
        claimedAt: row.claimedAt,
        heartbeatAt: row.heartbeatAt,
        finishedAt: row.finishedAt,
    });
}

/**
 * Stores jobs in Postgres, one statement per call. `onQueued` hears of each job written as
 * queued (its workspace), so waiting workers can be woken (the claim's long poll); inside a
 * transaction it is told after the commit (`DrizzleRunTransaction`).
 */
export class DrizzleJobRepository implements JobRepository {
    constructor(
        private readonly db: RunDatabase,
        private readonly onQueued?: (workspaceId: string) => void,
    ) {}

    private queued(job: Job): void {
        if (job.state === JobState.enum.queued) this.onQueued?.(job.workspaceId);
    }

    async add(job: Job): Promise<void> {
        await this.db.insert(jobs).values({
            id: job.id,
            workspaceId: job.workspaceId,
            ticketId: job.ticketId,
            workerId: job.workerId,
            runId: job.runId,
            payload: job.payload,
            needs: job.needs,
            state: job.state,
            statusLine: job.statusLine,
            log: job.log,
            question: job.question,
            answer: job.answer,
            sessionId: job.sessionId,
            liveUsage: job.liveUsage,
            createdAt: job.createdAt,
            claimedAt: job.claimedAt,
            heartbeatAt: job.heartbeatAt,
            finishedAt: job.finishedAt,
        });
        this.queued(job);
    }

    async save(job: Job): Promise<void> {
        await this.db
            .update(jobs)
            .set({
                workerId: job.workerId,
                payload: job.payload,
                state: job.state,
                statusLine: job.statusLine,
                log: job.log,
                question: job.question,
                answer: job.answer,
                sessionId: job.sessionId,
                liveUsage: job.liveUsage,
                claimedAt: job.claimedAt,
                heartbeatAt: job.heartbeatAt,
                finishedAt: job.finishedAt,
            })
            .where(eq(jobs.id, job.id));
        this.queued(job);
    }

    async get(jobId: string): Promise<Job | null> {
        const [row] = await this.db.select().from(jobs).where(eq(jobs.id, jobId));
        return row === undefined ? null : toDomain(row);
    }

    async listClaimable(
        worker: ClaimingWorker,
        limit: number,
        ticketId?: string,
        kinds?: readonly string[],
    ): Promise<Job[]> {
        const repos = JSON.stringify(worker.repoKeys);
        const secrets = JSON.stringify(worker.secretNames);
        const rows = await this.db
            .select()
            .from(jobs)
            .where(
                and(
                    eq(jobs.workspaceId, worker.workspaceId),
                    eq(jobs.state, JobState.enum.queued),
                    ticketId === undefined ? undefined : eq(jobs.ticketId, ticketId),
                    kinds === undefined
                        ? undefined
                        : or(
                              inArray(sql`${jobs.payload} ->> 'kind'`, [...kinds]),
                              // A Conductor Planner turn runs beside the worker's one job, so a
                              // steer is answered while a step runs (it works in no ticket folder).
                              sql`${jobs.payload} -> 'chat' ->> 'conductor' is not null`,
                          ),
                    or(
                        eq(jobs.workerId, worker.workerId),
                        and(
                            isNull(jobs.workerId),
                            sql`(${jobs.needs} -> 'repos') <@ ${repos}::jsonb`,
                            sql`(${jobs.needs} -> 'secrets') <@ ${secrets}::jsonb`,
                            sql`(
                                coalesce(${jobs.needs} ->> 'github', '') = ''
                                or ${worker.githubCli}::boolean
                                or jsonb_build_array(${jobs.needs} ->> 'github') <@ ${secrets}::jsonb
                            )`,
                        ),
                    ),
                ),
            )
            .orderBy(asc(jobs.createdAt))
            .limit(limit);
        return rows.map(toDomain);
    }

    async listQueued(workspaceId: string): Promise<Job[]> {
        const rows = await this.db
            .select()
            .from(jobs)
            .where(and(eq(jobs.workspaceId, workspaceId), eq(jobs.state, JobState.enum.queued)))
            .orderBy(asc(jobs.createdAt));
        return rows.map(toDomain);
    }

    async listByTicket(ticketId: string): Promise<Job[]> {
        const rows = await this.db
            .select()
            .from(jobs)
            .where(eq(jobs.ticketId, ticketId))
            .orderBy(asc(jobs.createdAt));
        return rows.map(toDomain);
    }

    async listStale(before: Date): Promise<Job[]> {
        const rows = await this.db
            .select()
            .from(jobs)
            .where(and(eq(jobs.state, JobState.enum.running), lt(jobs.heartbeatAt, before)));
        return rows.map(toDomain);
    }
}
