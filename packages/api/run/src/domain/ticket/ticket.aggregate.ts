import {
    MAX_RUN_EVENTS,
    TicketStatus,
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
    type AgentNoteSection,
    type TicketEarlierRun,
    type TicketPriority,
    type UpdateTicketToolInput,
    type TicketLibrary,
    type TicketRepository,
    type TicketRunState,
} from '@landed/contracts';
import {
    applyAgentTicketUpdate,
    type AgentEditableFields,
    type AgentTicketAuthor,
} from './agent-ticket-update';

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

/**
 * A sub-ticket an agent made (`create_sub_tickets`): the parent's run of the block that made
 * it, the block, and the branch its own branch starts from (the parent's).
 */
export interface SubTicketOrigin {
    readonly runId: string;
    readonly nodeId: string;
    readonly nodeTitle: string;
    readonly branchFrom: string;
}

/**
 * What a ticket runs with, copied when it starts: the workspace's repositories, the project's
 * default ones, its pipeline and library.
 */
export interface TicketSnapshot {
    /** The workspace's repositories as they were, by key. */
    readonly repositories: readonly TicketRepository[];
    /** The project's default repositories, by key, the primary one first. */
    readonly defaultRepos: readonly string[];
    /** The project's pipeline it runs, and its name then; null for a Conductor plan. */
    readonly pipelineId: string | null;
    readonly pipelineName: string;
    readonly pipelineVersion: number;
    readonly graph: PipelineGraph;
    readonly library: TicketLibrary;
    /** The project's max spend per ticket, in US dollars; null for none. */
    readonly budgetUsd: number | null;
}

/** What a person writes on a ticket. */
export interface TicketFields {
    readonly title: string;
    readonly description: string;
    readonly type: string | null;
    readonly labels: readonly string[];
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
    /** One of its project's ticket types, or none. */
    readonly type: string | null;
    readonly labels: readonly string[];
    /** How urgent it is; null for none (set by agents' `update_ticket`). */
    readonly priority: TicketPriority | null;
    /** What its agents wrote for people (`update_ticket` sections), oldest first. */
    readonly agentNotes: readonly AgentNoteSection[];
    readonly createdBy: string;
    readonly createdByName: string;
    /**
     * The worker it is pinned to: the one that claimed its first job that needed a repository;
     * null until then. Its later jobs that need a repository go there.
     */
    readonly workerId: string | null;
    /**
     * The workspace's repositories as they were when it started, by key; none for a child run
     * of a test run in a temporary folder.
     */
    readonly repositories: readonly TicketRepository[];
    /** The project's default repositories when it started, by key, the primary one first. */
    readonly defaultRepos: readonly string[];
    /** Its chosen repositories (`@Ticket.repos`), by key, the primary one first. */
    readonly repos: readonly string[];
    /**
     * The project's pipeline it runs (chosen when it was created: by the person, by a pick rule
     * or the project's default) and its name then; null for tasks and child runs.
     */
    readonly pipelineId: string | null;
    readonly pipelineName: string | null;
    /** A sub-ticket: its parent ticket in the same project, by id and number; null otherwise. */
    readonly parentTicketId: string | null;
    readonly parentNumber: number | null;
    /** A sub-ticket an agent made: where it comes from; null otherwise. */
    readonly origin: SubTicketOrigin | null;
    /** The pipeline and the library items it started with. */
    readonly pipelineVersion: number;
    readonly graph: PipelineGraph;
    readonly library: TicketLibrary;
    /**
     * Its max spend in US dollars, checked before each new job: the project's when it started,
     * raised by a person from the Inbox; null for none.
     */
    readonly budgetUsd: number | null;
    readonly run: TicketRunState;
    /** Its earlier runs through the pipeline, oldest first, when it was started again. */
    readonly earlierRuns: readonly TicketEarlierRun[];
    readonly version: number;
    readonly createdAt: Date;
    readonly updatedAt: Date;
    /** When its current run started; null for a draft. */
    readonly startedAt: Date | null;
    /** Who started its current run (a person's name); null for a draft. */
    readonly runStartedBy: string | null;
    readonly finishedAt: Date | null;
    /**
     * "Pin agent versions": its steps run the agents as its run started with them (the copy in
     * `library`); off, each new job takes the library's agent as it is then.
     */
    readonly pinAgents: boolean;
}

/** The agent a job of an agent block was built with, kept on the block's run. */
export interface AgentUsed {
    readonly agentId: string;
    readonly version: number;
    readonly commandsMode: NodeRunRecord['agentCommandsMode'];
    readonly source: NonNullable<NodeRunRecord['agentSource']>;
}

/** A draft's run state: nothing ran, and it waits for a person to start it. */
const draftRunState = (): TicketRunState => ({
    ...initialRunState(),
    status: TicketStatus.enum.draft,
    waitingOn: null,
});

/** What the engine needs from the outside world for one event. */
export interface AdvanceContext {
    readonly now: Date;
    readonly newId: () => string;
    /** What its sub-tickets' runs cost so far, in US dollars: it counts toward its max spend. */
    readonly subTicketSpentUsd?: number;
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
        props: Omit<
            TicketState,
            | 'run'
            | 'version'
            | 'updatedAt'
            | 'finishedAt'
            | 'startedAt'
            | 'earlierRuns'
            | 'type'
            | 'labels'
            | 'pipelineId'
            | 'pipelineName'
            | 'runStartedBy'
            | 'parentTicketId'
            | 'parentNumber'
            | 'origin'
            | 'pinAgents'
            | 'priority'
            | 'agentNotes'
        > &
            Partial<
                Pick<
                    TicketState,
                    | 'priority'
                    | 'type'
                    | 'labels'
                    | 'pipelineId'
                    | 'pipelineName'
                    | 'parentTicketId'
                    | 'parentNumber'
                    | 'origin'
                    | 'pinAgents'
                >
            >,
    ): Ticket {
        return new Ticket({
            ...props,
            pinAgents: props.pinAgents ?? false,
            priority: props.priority ?? null,
            agentNotes: [],
            type: props.type ?? null,
            labels: props.labels ?? [],
            pipelineId: props.pipelineId ?? null,
            pipelineName: props.pipelineName ?? null,
            parentTicketId: props.parentTicketId ?? null,
            parentNumber: props.parentNumber ?? null,
            origin: props.origin ?? null,
            run: initialRunState(),
            earlierRuns: [],
            version: 0,
            updatedAt: props.createdAt,
            startedAt: props.createdAt,
            runStartedBy: props.createdByName,
            finishedAt: null,
        });
    }

    /**
     * A new draft: written but not started, so it runs with nothing yet. `start` copies what it
     * runs with when a person starts it.
     */
    static createDraft(
        props: Omit<
            TicketState,
            | 'run'
            | 'version'
            | 'updatedAt'
            | 'finishedAt'
            | 'startedAt'
            | 'earlierRuns'
            | 'kind'
            | 'parent'
            | 'pipelineVersion'
            | 'graph'
            | 'library'
            | 'budgetUsd'
            | 'runStartedBy'
            | 'parentTicketId'
            | 'parentNumber'
            | 'origin'
            | 'pinAgents'
            | 'priority'
            | 'agentNotes'
        > &
            Partial<
                Pick<TicketState, 'parentTicketId' | 'parentNumber' | 'pinAgents' | 'priority'>
            >,
    ): Ticket {
        return new Ticket({
            ...props,
            pinAgents: props.pinAgents ?? false,
            priority: props.priority ?? null,
            agentNotes: [],
            kind: 'pipeline',
            parent: null,
            pipelineVersion: 0,
            graph: { nodes: [], edges: [] },
            library: {
                agents: [],
                skills: [],
                blocks: [],
                instructions: [],
                mcpServers: [],
                workerMcpServers: [],
                repoKeys: {},
            },
            budgetUsd: null,
            parentTicketId: props.parentTicketId ?? null,
            parentNumber: props.parentNumber ?? null,
            origin: null,
            run: draftRunState(),
            earlierRuns: [],
            version: 0,
            updatedAt: props.createdAt,
            startedAt: null,
            runStartedBy: null,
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
    get type(): string | null {
        return this.props.type;
    }
    get labels(): readonly string[] {
        return this.props.labels;
    }
    get priority(): TicketPriority | null {
        return this.props.priority;
    }
    get agentNotes(): readonly AgentNoteSection[] {
        return this.props.agentNotes;
    }
    get earlierRuns(): readonly TicketEarlierRun[] {
        return this.props.earlierRuns;
    }
    get parentTicketId(): string | null {
        return this.props.parentTicketId;
    }
    get parentNumber(): number | null {
        return this.props.parentNumber;
    }
    get origin(): SubTicketOrigin | null {
        return this.props.origin;
    }
    get pinAgents(): boolean {
        return this.props.pinAgents;
    }
    get runStartedBy(): string | null {
        return this.props.runStartedBy;
    }
    get startedAt(): Date | null {
        return this.props.startedAt === null ? null : new Date(this.props.startedAt.getTime());
    }
    get isDraft(): boolean {
        return this.props.run.status === TicketStatus.enum.draft;
    }
    /** 1 for its first run through the pipeline, then 2… */
    get runNumber(): number {
        return this.props.earlierRuns.length + 1;
    }
    get createdBy(): string {
        return this.props.createdBy;
    }
    get createdByName(): string {
        return this.props.createdByName;
    }
    get workerId(): string | null {
        return this.props.workerId;
    }
    get repositories(): readonly TicketRepository[] {
        return this.props.repositories;
    }
    get defaultRepos(): readonly string[] {
        return this.props.defaultRepos;
    }
    get repos(): readonly string[] {
        return this.props.repos;
    }
    get pipelineId(): string | null {
        return this.props.pipelineId;
    }
    get pipelineName(): string | null {
        return this.props.pipelineName;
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
    get budgetUsd(): number | null {
        return this.props.budgetUsd;
    }
    /** What its current run's blocks cost so far, as reported, in US dollars. */
    get spentUsd(): number {
        const total = this.props.run.runs.reduce((sum, { costUsd }) => sum + (costUsd ?? 0), 0);
        return Math.round(total * 100) / 100;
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

    /** The Wait block's run the ticket waits at; null when it waits on nothing of the kind. */
    private get waitingRun(): NodeRunRecord | null {
        const run = this.props.run;
        if (run.status !== TicketStatus.enum.waiting) return null;
        const current = run.runs.filter(({ nodeId }) => nodeId === run.currentNodeId).at(-1);
        return current !== undefined && current.status === 'waiting' && current.wait !== null
            ? current
            : null;
    }

    /**
     * When Landed should look at the ticket next, while it waits at a Wait block: a CI poll,
     * or the time out; null otherwise. The wait scheduler sends `wake` then.
     */
    get wakeAt(): Date | null {
        const wait = this.waitingRun?.wait;
        return wait === undefined || wait === null ? null : new Date(wait.wakeAt);
    }

    /** The webhook token the ticket waits on a call to; null when it waits on none. */
    get waitHook(): string | null {
        const wait = this.waitingRun?.wait;
        return wait?.mode === 'webhook' ? wait.hookToken : null;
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
            ticket: {
                title: this.props.title,
                description: this.props.description,
                type: this.props.type,
                labels: this.props.labels,
                repos: this.props.repos,
                key: this.key,
            },
            budgetUsd: this.props.budgetUsd,
            subTicketSpentUsd: context.subTicketSpentUsd ?? 0,
        });
        if (result.ignored) return { effects: [], ignored: true };
        this.touch(result.state, context.now);
        return { effects: result.effects, ignored: false };
    }

    /** A draft's new title, description, type, labels and repositories. */
    edit(fields: TicketFields & { readonly repos: readonly string[] }, now: Date): void {
        this.props = {
            ...this.props,
            ...fields,
            labels: [...fields.labels],
            repos: [...fields.repos],
            version: this.props.version + 1,
            updatedAt: now,
        };
    }

    /**
     * Readies a draft, or a ticket that is done or stopped, for a run through the pipeline as it
     * is now: it copies what it runs with, and its run starts over (`advance` it with `start`).
     * A finished run is kept as an earlier run.
     */
    begin(snapshot: TicketSnapshot, now: Date, startedBy: string): void {
        const earlier: TicketEarlierRun[] = this.isDraft
            ? []
            : [
                  {
                      number: this.runNumber,
                      pipelineVersion: this.props.pipelineVersion,
                      status: this.props.run.status,
                      reason: this.props.run.reason,
                      startedAt: (this.props.startedAt ?? this.props.createdAt).toISOString(),
                      finishedAt: this.props.finishedAt?.toISOString() ?? null,
                      runs: this.props.run.runs,
                      pipelineId: this.props.pipelineId,
                      pipelineName: this.props.pipelineName,
                      startedBy: this.props.runStartedBy,
                      pullRequests: this.props.run.pullRequests,
                  },
              ];
        this.props = {
            ...this.props,
            ...snapshot,
            // A ticket started again keeps its worker: its worktrees are there.
            workerId: this.props.workerId,
            run: initialRunState(),
            earlierRuns: [...this.props.earlierRuns, ...earlier],
            version: this.props.version + 1,
            updatedAt: now,
            startedAt: now,
            runStartedBy: startedBy,
            finishedAt: null,
        };
    }

    /**
     * A Conductor replan: the ticket runs a new version of its plan from now on. The map and the
     * library copy are replaced; its runs so far are kept (a run from a changed step follows).
     */
    replacePlan(
        plan: {
            graph: PipelineGraph;
            library: TicketLibrary;
            name: string;
            budgetUsd: number | null;
        },
        now: Date,
    ): void {
        this.props = {
            ...this.props,
            graph: plan.graph,
            library: plan.library,
            pipelineName: plan.name,
            pipelineVersion: this.props.pipelineVersion + 1,
            budgetUsd: plan.budgetUsd,
            version: this.props.version + 1,
            updatedAt: now,
        };
    }

    /** Raises its max spend by `amountUsd`, from what it is (from 0 when it has none). */
    raiseBudget(amountUsd: number, now: Date): void {
        const raised = Math.round(((this.props.budgetUsd ?? 0) + amountUsd) * 100) / 100;
        this.props = {
            ...this.props,
            budgetUsd: raised,
            version: this.props.version + 1,
            updatedAt: now,
        };
    }

    /** Pins it to the worker that claimed its first job that needs a repository. */
    pin(workerId: string, now: Date): void {
        if (this.props.workerId !== null) return;
        this.props = {
            ...this.props,
            workerId,
            version: this.props.version + 1,
            updatedAt: now,
        };
    }

    /**
     * A person (through Ask AI) sets labels, priority, type or title, or writes an Agent notes
     * section, by the same rules as an agent's `update_ticket`; returns the changes in words.
     */
    updateByPerson(
        input: UpdateTicketToolInput,
        personName: string,
        projectTypes: readonly string[],
        now: Date,
    ): string[] {
        const { fields, changes } = applyAgentTicketUpdate(
            this.props,
            input,
            {
                agentName: personName,
                agentVersion: null,
                nodeId: '',
                blockTitle: 'Ask AI',
                runId: null,
            },
            projectTypes,
            now,
        );
        if (changes.length === 0) return changes;
        this.props = { ...this.props, ...fields, version: this.props.version + 1, updatedAt: now };
        return changes;
    }

    /** Puts fields a person's update changed back as they were (Undo). */
    restoreEditable(fields: Partial<AgentEditableFields>, now: Date): void {
        this.props = { ...this.props, ...fields, version: this.props.version + 1, updatedAt: now };
    }

    /** Turns "Pin agent versions" on or off; its next jobs go by it. */
    setPinAgents(pinAgents: boolean, now: Date): void {
        if (this.props.pinAgents === pinAgents) return;
        this.props = {
            ...this.props,
            pinAgents,
            version: this.props.version + 1,
            updatedAt: now,
        };
    }

    /** Notes the job that runs a run of a block, and the agent it was built with. */
    attachJob(runId: string, jobId: string, now: Date, agent: AgentUsed | null = null): void {
        const runs = this.props.run.runs.map((run) =>
            run.id === runId ? { ...run, jobId, ...agentFieldsOf(agent) } : run,
        );
        this.touch({ ...this.props.run, runs }, now);
    }

    /**
     * Notes that a run of an agent block goes on with a newer version of its agent (a person's
     * answer resumed it with the version the library has now).
     */
    noteAgentUpdated(runId: string, agent: AgentUsed, now: Date): void {
        const runs = this.props.run.runs.map((run) =>
            run.id === runId ? { ...run, ...agentFieldsOf(agent) } : run,
        );
        this.touch({ ...this.props.run, runs }, now);
    }

    /**
     * An agent's `update_ticket` from the run `author.runId`: changes what it asked for and
     * notes a `ticketUpdated` event on that run (the timeline and the Run tab show it). Returns
     * each change in words, none when nothing changed. Throws `AgentTicketUpdateRefused` when
     * a limit or rule says no; then nothing changed.
     */
    updateByAgent(
        input: UpdateTicketToolInput,
        author: AgentTicketAuthor,
        projectTypes: readonly string[],
        now: Date,
    ): string[] {
        const { fields, changes } = applyAgentTicketUpdate(
            this.props,
            input,
            author,
            projectTypes,
            now,
        );
        if (changes.length === 0) return changes;
        const event = {
            type: 'ticketUpdated' as const,
            at: now.toISOString(),
            agentName: author.agentName,
            blockTitle: author.blockTitle,
            changes: changes.map((one) => one.slice(0, 2000)),
        };
        const runs = this.props.run.runs.map((run) =>
            run.id === author.runId
                ? { ...run, events: [...run.events, event].slice(-MAX_RUN_EVENTS) }
                : run,
        );
        this.props = { ...this.props, ...fields };
        this.touch({ ...this.props.run, runs }, now);
        return changes;
    }

    private touch(run: TicketRunState, now: Date): void {
        const finished = isTicketFinished(run.status);
        const finishing = finished && this.props.finishedAt === null;
        this.props = {
            ...this.props,
            run,
            version: this.props.version + 1,
            updatedAt: now,
            // A run a person reopened ("Run from this step" on a done ticket) is not over.
            finishedAt: finishing ? now : finished ? this.props.finishedAt : null,
        };
    }
}

/** What a block's run keeps of the agent its job was built with. */
function agentFieldsOf(
    agent: AgentUsed | null,
): Pick<NodeRunRecord, 'agentId' | 'agentVersion' | 'agentCommandsMode' | 'agentSource'> | object {
    return agent === null
        ? {}
        : {
              agentId: agent.agentId,
              agentVersion: agent.version,
              agentCommandsMode: agent.commandsMode,
              agentSource: agent.source,
          };
}
