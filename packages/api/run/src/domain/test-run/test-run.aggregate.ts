import {
    isTestRunOver,
    MAX_RUN_EVENTS,
    TestRunState,
    type CreateTestRunInput,
    type FolderPick,
    type McpToolInfo,
    type OutputData,
    type RunEvent,
    type SkillPick,
    type TestRunKind,
} from '@landed/contracts';

/** What a test run's job ended with. */
export interface TestRunResult {
    readonly output: string | null;
    readonly data: OutputData | null;
    readonly error: string | null;
    readonly costUsd: number | null;
    readonly turns: number | null;
    readonly picks: readonly SkillPick[] | null;
    readonly tools: readonly McpToolInfo[] | null;
    readonly folderPick: FolderPick | null;
}

/** Everything a test run holds, as it is stored. */
export interface TestRunProps {
    readonly id: string;
    readonly workspaceId: string;
    readonly createdBy: string;
    readonly kind: TestRunKind;
    readonly workerId: string;
    readonly projectId: string | null;
    readonly jobId: string;
    readonly request: CreateTestRunInput;
    readonly state: TestRunState;
    /** What happened inside an agent's run (milestones, checks), as the worker reported it. */
    readonly events: readonly RunEvent[];
    readonly result: TestRunResult | null;
    readonly createdAt: Date;
    readonly startedAt: Date | null;
    readonly finishedAt: Date | null;
}

const emptyResult: TestRunResult = {
    output: null,
    data: null,
    error: null,
    costUsd: null,
    turns: null,
    picks: null,
    tools: null,
    folderPick: null,
};

/**
 * A test run: one job that is not part of a ticket, on the worker a person picked. It is queued
 * until the worker claims its job, then running until the job finishes, fails, is lost or is
 * cancelled. Its result is what the job ended with.
 */
export class TestRun {
    private constructor(private props: TestRunProps) {}

    /** A new test run, queued with its job. */
    static queue(
        props: Omit<TestRunProps, 'state' | 'events' | 'result' | 'startedAt' | 'finishedAt'>,
    ): TestRun {
        return new TestRun({
            ...props,
            state: TestRunState.enum.queued,
            events: [],
            result: null,
            startedAt: null,
            finishedAt: null,
        });
    }

    /** A test run as it was stored; for repositories only. */
    static restore(props: TestRunProps): TestRun {
        return new TestRun(props);
    }

    get id(): string {
        return this.props.id;
    }
    get workspaceId(): string {
        return this.props.workspaceId;
    }
    get createdBy(): string {
        return this.props.createdBy;
    }
    get kind(): TestRunKind {
        return this.props.kind;
    }
    get workerId(): string {
        return this.props.workerId;
    }
    get projectId(): string | null {
        return this.props.projectId;
    }
    get jobId(): string {
        return this.props.jobId;
    }
    get request(): CreateTestRunInput {
        return this.props.request;
    }
    get state(): TestRunState {
        return this.props.state;
    }
    get events(): readonly RunEvent[] {
        return this.props.events;
    }
    get result(): TestRunResult | null {
        return this.props.result;
    }
    get createdAt(): Date {
        return this.props.createdAt;
    }
    get startedAt(): Date | null {
        return this.props.startedAt;
    }
    get finishedAt(): Date | null {
        return this.props.finishedAt;
    }
    get over(): boolean {
        return isTestRunOver(this.props.state);
    }

    /** The worker claimed its job. */
    start(now: Date): void {
        if (this.over) return;
        this.props = { ...this.props, state: TestRunState.enum.running, startedAt: now };
    }

    /** What happened inside the agent's run; the oldest go once there are too many. */
    addEvents(events: readonly RunEvent[]): void {
        if (this.over || events.length === 0) return;
        this.props = {
            ...this.props,
            events: [...this.props.events, ...events].slice(-MAX_RUN_EVENTS),
        };
    }

    /** Its job finished. */
    finish(result: Partial<TestRunResult>, now: Date): void {
        this.end(TestRunState.enum.finished, result, now);
    }

    /** Its job failed. */
    fail(result: Partial<TestRunResult>, now: Date): void {
        this.end(TestRunState.enum.failed, result, now);
    }

    /** A person stopped it before it was over. */
    cancel(now: Date): void {
        this.end(TestRunState.enum.cancelled, {}, now);
    }

    /** Its worker stopped reporting on its job. */
    lose(now: Date): void {
        this.end(TestRunState.enum.lost, { error: 'The worker stopped reporting.' }, now);
    }

    private end(state: TestRunState, result: Partial<TestRunResult>, now: Date): void {
        if (this.over) return;
        this.props = {
            ...this.props,
            state,
            result: { ...emptyResult, ...result },
            finishedAt: now,
        };
    }
}
