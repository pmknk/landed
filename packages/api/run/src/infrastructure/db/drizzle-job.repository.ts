import { JobAnswer, JobState, QuestionSuggestion, WorkerJob } from '@landed/contracts';
import { and, asc, eq, lt } from 'drizzle-orm';
import { z } from 'zod';
import { Job, type JobQuestion } from '../../domain/job/job.aggregate';
import type { JobRepository } from '../../domain/ports/job.repository';
import type { RunDatabase } from './database';
import { jobs } from './schema';

type JobRow = typeof jobs.$inferSelect;

const StoredQuestion = z.object({
    id: z.uuid(),
    text: z.string(),
    suggestions: z.array(QuestionSuggestion),
    askedAt: z.iso.datetime(),
});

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
        state: JobState.parse(row.state),
        statusLine: row.statusLine,
        log: row.log,
        question,
        answer: row.answer === null ? null : JobAnswer.parse(row.answer),
        sessionId: row.sessionId,
        createdAt: row.createdAt,
        claimedAt: row.claimedAt,
        heartbeatAt: row.heartbeatAt,
        finishedAt: row.finishedAt,
    });
}

/** Stores jobs in Postgres, one statement per call. */
export class DrizzleJobRepository implements JobRepository {
    constructor(private readonly db: RunDatabase) {}

    async add(job: Job): Promise<void> {
        await this.db.insert(jobs).values({
            id: job.id,
            workspaceId: job.workspaceId,
            ticketId: job.ticketId,
            workerId: job.workerId,
            runId: job.runId,
            payload: job.payload,
            state: job.state,
            statusLine: job.statusLine,
            log: job.log,
            question: job.question,
            answer: job.answer,
            sessionId: job.sessionId,
            createdAt: job.createdAt,
            claimedAt: job.claimedAt,
            heartbeatAt: job.heartbeatAt,
            finishedAt: job.finishedAt,
        });
    }

    async save(job: Job): Promise<void> {
        await this.db
            .update(jobs)
            .set({
                state: job.state,
                statusLine: job.statusLine,
                log: job.log,
                question: job.question,
                answer: job.answer,
                sessionId: job.sessionId,
                claimedAt: job.claimedAt,
                heartbeatAt: job.heartbeatAt,
                finishedAt: job.finishedAt,
            })
            .where(eq(jobs.id, job.id));
    }

    async get(jobId: string): Promise<Job | null> {
        const [row] = await this.db.select().from(jobs).where(eq(jobs.id, jobId));
        return row === undefined ? null : toDomain(row);
    }

    async nextQueued(workerId: string, ticketId?: string): Promise<Job | null> {
        const [row] = await this.db
            .select()
            .from(jobs)
            .where(
                and(
                    eq(jobs.workerId, workerId),
                    eq(jobs.state, JobState.enum.queued),
                    ticketId === undefined ? undefined : eq(jobs.ticketId, ticketId),
                ),
            )
            .orderBy(asc(jobs.createdAt))
            .limit(1);
        return row === undefined ? null : toDomain(row);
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
