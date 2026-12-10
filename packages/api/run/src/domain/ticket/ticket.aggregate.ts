import {
    advanceTicket,
    catalogOfLibrary,
    runGraphOf,
    initialRunState,
    isTicketFinished,
    ticketBranchOf,
    ticketKeyOf,
    type EngineEffect,
    type EngineEvent,
    type NodeRunRecord,
    type PipelineCatalog,
    type PipelineGraph,
    type TicketLibrary,
    type TicketRunState,
} from '@landed/contracts';

/**
 * What a ticket is: a run through its project's pipeline, an ad-hoc `task` from the Inbox, or
 * a `child` run of a sub-pipeline an agent called as a tool (never listed).
 */
export type TicketKindOf = 'pipeline' | 'task' | 'child';

/** A child run's parent: the agent job that called the sub-pipeline, and its ticket. */
export interface TicketParent {
    readonly jobId: string;
    readonly ticketId: string;
    /** The parent ticket's key and branch: the child's jobs run in its folder. */
    readonly key: string;
    readonly branch: string;
    /** The sub-pipeline's block id. */
    readonly blockId: string;
}

/** Everything a ticket holds, as it is stored. */
export interface TicketState {
    readonly kind: TicketKindOf;
    /** Child runs: the job that called them; null otherwise. */
    readonly parent: TicketParent | null;
    readonly id: string;
    readonly workspaceId: string;
    readonly projectId: string;
    readonly projectKey: string;
    readonly number: number;
    readonly title: string;
    readonly description: string;
    readonly createdBy: string;
    readonly createdByName: string;
    /** Where it runs, as the project was when it started. */
    readonly workerId: string;
    readonly folder: string;
    readonly mainBranch: string;
    /** The pipeline and the library items it started with. */
    readonly pipelineVersion: number;
    readonly graph: PipelineGraph;
    readonly library: TicketLibrary;
    readonly run: TicketRunState;
    readonly version: number;
    readonly createdAt: Date;
    readonly updatedAt: Date;
    readonly finishedAt: Date | null;
}

/** What the engine needs from the outside world for one event. */
export interface AdvanceContext {
    readonly now: Date;
    readonly newId: () => string;
}

/**
 * A ticket: a piece of work moved through the pipeline it started with by the run engine
 * (`advanceTicket` in the contracts). Its whole run — where it is, its loops and every run of
 * a block — is one value, replaced by each event; `version` goes up with each.
 */
export class Ticket {
    private constructor(private props: TicketState) {}

    /** A new ticket, before Start: `advance` it with `start` to set it off. */
    static create(
        props: Omit<TicketState, 'run' | 'version' | 'updatedAt' | 'finishedAt'>,
    ): Ticket {
        return new Ticket({
            ...props,
            run: initialRunState(),
            version: 0,
            updatedAt: props.createdAt,
            finishedAt: null,
        });
    }

    /** A ticket as it was stored; for repositories only. */
    static restore(state: TicketState): Ticket {
        return new Ticket(state);
    }

    get id(): string {
        return this.props.id;
    }
    get kind(): TicketKindOf {
        return this.props.kind;
    }
    get parent(): TicketParent | null {
        return this.props.parent;
    }
    get workspaceId(): string {
        return this.props.workspaceId;
    }
    get projectId(): string {
        return this.props.projectId;
    }
    get projectKey(): string {
        return this.props.projectKey;
    }
    get number(): number {
        return this.props.number;
    }
    get title(): string {
        return this.props.title;
    }
    get description(): string {
        return this.props.description;
    }
    get createdBy(): string {
        return this.props.createdBy;
    }
    get createdByName(): string {
        return this.props.createdByName;
    }
    get workerId(): string {
        return this.props.workerId;
    }
    get folder(): string {
        return this.props.folder;
    }
    get mainBranch(): string {
        return this.props.mainBranch;
    }
    get pipelineVersion(): number {
        return this.props.pipelineVersion;
    }
    get graph(): PipelineGraph {
        return this.props.graph;
    }
    get library(): TicketLibrary {
        return this.props.library;
    }
    get run(): TicketRunState {
        return this.props.run;
    }
    get version(): number {
        return this.props.version;
    }
    get createdAt(): Date {
        return new Date(this.props.createdAt.getTime());
    }
    get updatedAt(): Date {
        return new Date(this.props.updatedAt.getTime());
    }
    get finishedAt(): Date | null {
        return this.props.finishedAt === null ? null : new Date(this.props.finishedAt.getTime());
    }

    /** `WEB-12`; a child run has its parent's. */
    get key(): string {
        return this.props.parent?.key ?? ticketKeyOf(this.props.projectKey, this.props.number);
    }

    /** `landed/WEB-12`; a child run works on its parent's branch. */
    get branch(): string {
        return (
            this.props.parent?.branch ?? ticketBranchOf(this.props.projectKey, this.props.number)
        );
    }

    get finished(): boolean {
        return isTicketFinished(this.props.run.status);
    }

    get catalog(): PipelineCatalog {
        return catalogOfLibrary(this.props.library);
    }

    /** The map it runs: its pipeline, with the maps of the sub-pipelines on it. */
    get runGraph(): PipelineGraph {
        return runGraphOf(this.props.graph, this.catalog);
    }

    /** The run with this id. */
    runOf(runId: string): NodeRunRecord | undefined {
        return this.props.run.runs.find(({ id }) => id === runId);
    }

    /**
     * Moves the ticket on by one event; returns what to carry out, or `ignored` when the event
     * does not apply to it as it is now (a late report on a job it left behind).
     */
    advance(
        event: EngineEvent,
        context: AdvanceContext,
    ): { effects: readonly EngineEffect[]; ignored: boolean } {
        const result = advanceTicket(this.props.graph, this.props.run, event, {
            now: context.now.toISOString(),
            newId: context.newId,
            catalog: this.catalog,
            ticket: { title: this.props.title, description: this.props.description },
        });
        if (result.ignored) return { effects: [], ignored: true };
        this.touch(result.state, context.now);
        return { effects: result.effects, ignored: false };
    }

    /** Notes the job that runs a run of a block. */
    attachJob(runId: string, jobId: string, now: Date): void {
        const runs = this.props.run.runs.map((run) => (run.id === runId ? { ...run, jobId } : run));
        this.touch({ ...this.props.run, runs }, now);
    }

    private touch(run: TicketRunState, now: Date): void {
        const finishing = isTicketFinished(run.status) && this.props.finishedAt === null;
        this.props = {
            ...this.props,
            run,
            version: this.props.version + 1,
            updatedAt: now,
            finishedAt: finishing ? now : this.props.finishedAt,
        };
    }
}
