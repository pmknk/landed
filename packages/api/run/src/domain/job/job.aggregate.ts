import {
    isJobOver,
    JobState,
    MAX_JOB_LOG_LENGTH,
    MAX_JOB_LOG_LINE_LENGTH,
    MAX_JOB_STATUS_LINE_LENGTH,
    type JobAnswer,
    type JobLiveUsage,
    type JobNeeds,
    type QuestionSuggestion,
    type WorkerJob,
} from '@landed/contracts';
import { JobOver } from '../run.errors';

/** The agent's question a job waits on. */
export interface JobQuestion {
    readonly id: string;
    readonly text: string;
    readonly suggestions: readonly QuestionSuggestion[];
    readonly askedAt: string;
}

/** Everything a job holds, as it is stored. */
export interface JobProps {
    readonly id: string;
    readonly workspaceId: string;
    readonly ticketId: string;
    /**
     * The worker it is for (a test run's, a pinned ticket's job that needs a repository) or was
     * claimed by; null while any worker that has what it `needs` may claim it.
     */
    readonly workerId: string | null;
    readonly runId: string;
    /** What the worker gets when it claims the job; its repositories' folders filled then. */
    readonly payload: WorkerJob;
    /** What a worker needs to claim it. */
    readonly needs: JobNeeds;
    readonly state: JobState;
    readonly statusLine: string | null;
    readonly log: string;
    readonly question: JobQuestion | null;
    readonly answer: JobAnswer | null;
    readonly sessionId: string | null;
    /** Jobs that run `claude`: their tokens, turns and model so far, as last reported. */
    readonly liveUsage: JobLiveUsage | null;
    readonly createdAt: Date;
    readonly claimedAt: Date | null;
    readonly heartbeatAt: Date | null;
    readonly finishedAt: Date | null;
}

/** A line cut to `MAX_JOB_LOG_LINE_LENGTH`, without line breaks inside. */
const cutLine = (line: string): string => {
    const flat = line.replace(/\r?\n/g, ' ');
    return flat.length > MAX_JOB_LOG_LINE_LENGTH
        ? `${flat.slice(0, MAX_JOB_LOG_LINE_LENGTH - 1)}…`
        : flat;
};

/**
 * The work of one run of an agent or a library block, for the project's worker: queued until
 * the worker claims it, then running (or waiting for a person's answer) until it is over. Its
 * log keeps the last `MAX_JOB_LOG_LENGTH` characters; the worker masks secret values in it.
 */
export class Job {
    private constructor(private props: JobProps) {}

    /** A new job, queued. */
    static queue(props: {
        id: string;
        workspaceId: string;
        ticketId: string;
        workerId: string | null;
        runId: string;
        payload: WorkerJob;
        needs?: JobNeeds;
        now: Date;
    }): Job {
        return new Job({
            ...props,
            needs: props.needs ?? { repos: [], secrets: [], github: null },
            state: JobState.enum.queued,
            statusLine: null,
            log: '',
            question: null,
            answer: null,
            sessionId: null,
            liveUsage: null,
            createdAt: props.now,
            claimedAt: null,
            heartbeatAt: null,
            finishedAt: null,
        });
    }

    /** A job as it was stored; for repositories only. */
    static restore(props: JobProps): Job {
        return new Job(props);
    }

    get id(): string {
        return this.props.id;
    }
    get workspaceId(): string {
        return this.props.workspaceId;
    }
    get ticketId(): string {
        return this.props.ticketId;
    }
    get workerId(): string | null {
        return this.props.workerId;
    }
    get needs(): JobNeeds {
        return this.props.needs;
    }
    get runId(): string {
        return this.props.runId;
    }
    get payload(): WorkerJob {
        return this.props.payload;
    }
    get state(): JobState {
        return this.props.state;
    }
    get statusLine(): string | null {
        return this.props.statusLine;
    }
    get log(): string {
        return this.props.log;
    }
    get question(): JobQuestion | null {
        return this.props.question;
    }
    get answer(): JobAnswer | null {
        return this.props.answer;
    }
    get sessionId(): string | null {
        return this.props.sessionId;
    }
    get liveUsage(): JobLiveUsage | null {
        return this.props.liveUsage;
    }
    get createdAt(): Date {
        return this.props.createdAt;
    }
    get claimedAt(): Date | null {
        return this.props.claimedAt;
    }
    get heartbeatAt(): Date | null {
        return this.props.heartbeatAt;
    }
    get finishedAt(): Date | null {
        return this.props.finishedAt;
    }

    get over(): boolean {
        return isJobOver(this.props.state);
    }

    /** The last `count` lines of the log. */
    logTail(count: number): string[] {
        if (this.props.log === '') return [];
        return this.props.log.split('\n').slice(-count);
    }

    /**
     * A worker claimed it: it runs from now, on that worker, with the payload as that worker
     * gets it (its repositories' folders there).
     */
    claim(now: Date, workerId: string, payload: WorkerJob): void {
        this.props = {
            ...this.props,
            workerId,
            payload,
            state: JobState.enum.running,
            claimedAt: now,
            heartbeatAt: now,
        };
    }

    /** The worker is still at it. Throws `JobOver` once it is over. */
    beat(now: Date): void {
        this.assertNotOver();
        this.props = { ...this.props, heartbeatAt: now };
    }

    /** Appends log lines (cut when long; the oldest go first) and sets the status line. */
    report(lines: readonly string[], statusLine: string | null | undefined, now: Date): void {
        this.beat(now);
        let log = this.props.log;
        if (lines.length > 0) {
            const added = lines.map(cutLine).join('\n');
            log = log === '' ? added : `${log}\n${added}`;
            if (log.length > MAX_JOB_LOG_LENGTH) {
                const cut = log.slice(log.length - MAX_JOB_LOG_LENGTH);
                const firstBreak = cut.indexOf('\n');
                log = firstBreak === -1 ? cut : cut.slice(firstBreak + 1);
            }
        }
        const status =
            statusLine === undefined
                ? this.props.statusLine
                : statusLine === null
                  ? null
                  : statusLine.replace(/\s+/g, ' ').trim().slice(0, MAX_JOB_STATUS_LINE_LENGTH);
        this.props = { ...this.props, log, statusLine: status };
    }

    /** The worker reported the job's usage so far; it replaces the last. */
    reportUsage(usage: JobLiveUsage | undefined): void {
        if (usage === undefined) return;
        this.assertNotOver();
        this.props = { ...this.props, liveUsage: usage };
    }

    /** The worker reported the `claude` session the job runs in. */
    noteSession(sessionId: string | undefined): void {
        if (sessionId === undefined || sessionId === this.props.sessionId) return;
        this.assertNotOver();
        this.props = { ...this.props, sessionId };
    }

    /** The agent asked a person: it waits for the answer. */
    ask(question: JobQuestion, sessionId: string | null, now: Date): void {
        this.beat(now);
        this.props = {
            ...this.props,
            state: JobState.enum.waiting_for_answer,
            question,
            answer: null,
            sessionId: sessionId ?? this.props.sessionId,
        };
    }

    /** A person answered: the job runs again, with the answer for the worker to resume with. */
    deliverAnswer(answer: JobAnswer, now: Date): void {
        this.assertNotOver();
        const update = answer.agentUpdate;
        const payload = this.props.payload;
        this.props = {
            ...this.props,
            // An answer that resumes the agent with a newer version: the job goes on with it.
            payload:
                update === null || payload.agent === null
                    ? payload
                    : { ...payload, agent: update.spec },
            state: JobState.enum.running,
            answer,
            // The worker gets a full heartbeat period to pick the answer up.
            heartbeatAt: now,
        };
    }

    finish(now: Date): void {
        this.end(JobState.enum.finished, now);
    }

    fail(now: Date): void {
        this.end(JobState.enum.failed, now);
    }

    /** No heartbeat came for too long. */
    lose(now: Date): void {
        this.end(JobState.enum.lost, now);
    }

    /** Its ticket no longer needs it; a job that is over stays as it is. */
    cancel(now: Date): void {
        if (this.over) return;
        this.end(JobState.enum.cancelled, now);
    }

    private end(state: JobState, now: Date): void {
        this.assertNotOver();
        this.props = { ...this.props, state, finishedAt: now };
    }

    private assertNotOver(): void {
        if (this.over) throw new JobOver();
    }
}
