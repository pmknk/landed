import { FAILED_OUTPUT_KEY } from '../library/block.schema';
import {
    CHANGED_REPOS_FIELD,
    CONDITION_OTHER_KEY,
    INPUT_OUTPUT_KEY,
    loopEdgeIds,
    nodeOutputs,
    nodeTitle,
    refsIn,
    START_OUTPUT_KEY,
    START_REF_TITLE,
    CONDITION_NO_KEY,
    CONDITION_YES_KEY,
    PUSH_OUTPUT_PUSHED,
    WAIT_OUTPUT_DONE,
    WAIT_OUTPUT_PASSED,
    WAIT_OUTPUT_TIMED_OUT,
    WAIT_PAYLOAD_FIELD,
    WAIT_SUB_TICKETS_FIELD,
    isFailedOutput,
    PERSON_ANSWERED_BY_FIELD,
    PERSON_NOTE_FIELD,
    type NodeOutput,
    type PipelineCatalog,
} from '../pipeline/pipeline-rules';
import {
    MAX_FLOW_DEPTH,
    MAX_WAIT_SECONDS,
    PipelineNodeKind,
    type AgentNode,
    type LibraryBlockNode,
    type OutputNode,
    type PipelineEdge,
    type PipelineGraph,
    type PipelineNode,
    type WaitNode,
} from '../pipeline/pipeline.schema';
import { CiPollResult, type AgentFeedback, type AgentRestart } from './job.schema';
import {
    TESTS_FAILED_OUTPUT,
    TESTS_FAILURES_FIELD,
    type AgentTestFailures,
} from '../testing/test-tools';
import { evaluateJsonCondition, evaluateJsonPath } from './json-path';
import {
    ConditionExpressionError,
    evaluateCondition,
    type ExpressionValue,
} from './condition-expression';
import type { QuestionSuggestion } from './inbox.schema';
import {
    MERGE_OUTPUT_CONFLICT,
    MERGE_OUTPUT_MERGED,
    MergeResult,
    type MergeSubTicket,
} from './sub-tickets.schema';
import {
    NodeRunStatus,
    TicketReasonCode,
    TicketStatus,
    TicketWaitingOn,
    hasRepoChanges,
    PushedBranch,
    type NodeRunRecord,
    MAX_RUN_EVENTS,
    type RepoChange,
    type RerunKind,
    type WaitState,
    type WaitSubTicket,
    type WaitTarget,
    type OutputData,
    type RunEvent,
    type TicketReason,
    type TicketRunState,
} from './ticket.schema';

// The engine that moves a ticket through its pipeline, as one pure function:
// `advanceTicket(graph, state, event, context) → { state, effects }`. It reads no database and
// no clock: the caller passes the time, a source of ids, the ticket and its library catalog,
// then stores the new state and carries out the effects (a job for the project's worker, an
// Inbox item, closing the ticket's other Inbox items, cancelling its jobs).
//
// Start goes on at once. Agent and library blocks get a job, with their `@refs` resolved from
// the outputs of earlier blocks. Conditions are worked out here (condition-expression.ts); one
// that fails leaves the ticket stuck. Person blocks get an Inbox question and the ticket waits.
// An output with a wire goes on to its target; a wire that goes back counts, and once it was
// followed more than its max the ticket is stuck. An output without a wire stops the ticket,
// and Done finishes it.
//
// A Push & PR block gets a job; when it pushed, the ticket keeps each repository's pushed branch
// and pull request. A Wait block waits with no job running: the run records when Landed looks
// at it next (`wait.wakeAt`), and the caller's scheduler sends `wake` then. A CI wait creates a
// short poll job at each look (unless the worker is offline: polls pause), and finishes Passed
// or Failed once every pushed repository's runs are completed; a webhook wait finishes when a
// call names the ticket (`hookReceived`); a timer finishes Done at its time. CI and webhook
// waits finish Timed out at their deadline.
//
// A ticket with a max spend (`budgetUsd`) is checked before each new job: once its runs cost
// that much, it is stuck there (`ticketBudget`) until a person raises it, goes on once, or
// stops it.
//
// A flow (a sub-pipeline) on the map runs inline, within the ticket: its blocks join the map as
// `<flow>/<block>` (`runGraphOf`), its run starts, then its Input node hands on the flow's
// inputs and its blocks run as any other, their `@refs` read inside it. Its run finishes with
// the output of the Output node it reaches, with that output's fields read from its blocks; an
// output inside it without a wire finishes it with Failed instead. A flow may hold flows that
// hold none: their blocks are `<flow>/<inner flow>/<block>`.

/** What separates a sub-pipeline block's id from the id of a block of its map. */
export const SUB_NODE_SEPARATOR = '/';

/** The flow block a block of a flow belongs to; null for a map's own block. */
export const parentNodeIdOf = (nodeId: string): string | null => {
    const at = nodeId.lastIndexOf(SUB_NODE_SEPARATOR);
    return at === -1 ? null : nodeId.slice(0, at);
};

/** How many flows deep a block sits: 0 on the map, 1 inside a flow, 2 inside a nested one. */
export const flowDepthOf = (nodeId: string): number => nodeId.split(SUB_NODE_SEPARATOR).length - 1;

/** The flow blocks a block sits in, outermost first: `a/b/c` is in `a` and `a/b`. */
export function ancestorNodeIdsOf(nodeId: string): string[] {
    const parts = nodeId.split(SUB_NODE_SEPARATOR);
    return parts.slice(1).map((_, index) => parts.slice(0, index + 1).join(SUB_NODE_SEPARATOR));
}

/**
 * The map a ticket runs: the pipeline's blocks and wires, and for each flow on it the blocks
 * and wires of its map, their ids as `<flow>/<id>`; a flow inside a flow the same way again,
 * down to main map → flow → flow.
 */
export function runGraphOf(graph: PipelineGraph, catalog: PipelineCatalog): PipelineGraph {
    const nodes: PipelineNode[] = [];
    const edges: PipelineEdge[] = [];
    const add = (map: PipelineGraph, prefix: string, depth: number) => {
        const inner = (id: string) => (prefix === '' ? id : `${prefix}${SUB_NODE_SEPARATOR}${id}`);
        nodes.push(...map.nodes.map((child) => ({ ...child, id: inner(child.id) })));
        edges.push(
            ...map.edges.map((edge) => ({
                ...edge,
                id: inner(edge.id),
                source: inner(edge.source),
                target: inner(edge.target),
            })),
        );
        if (depth >= MAX_FLOW_DEPTH) return;
        for (const node of map.nodes) {
            if (node.kind !== PipelineNodeKind.enum.block || node.blockId === null) continue;
            const sub = catalog.blocks.get(node.blockId)?.graph;
            if (sub !== undefined) add(sub, inner(node.id), depth + 1);
        }
    };
    add(graph, '', 0);
    return { nodes, edges };
}

/** What the engine needs besides the map and the state. */
export interface EngineContext {
    /** Now, as an ISO 8601 instant. */
    readonly now: string;
    /** A new unique id (a UUID) for a run or an Inbox item. */
    readonly newId: () => string;
    /** The ticket's library, for library blocks' outputs. */
    readonly catalog: PipelineCatalog;
    /** The ticket itself: what `@Ticket.title`, `.description`, `.type` and `.labels` read. */
    readonly ticket: {
        readonly title: string;
        readonly description: string;
        readonly type?: string | null;
        readonly labels?: readonly string[];
        /** The keys of its repositories: what `@Ticket.repos` reads. */
        readonly repos?: readonly string[];
        /** Its id, `WEB-12`: what `@Ticket.key` reads. */
        readonly key?: string;
    };
    /**
     * The ticket's max spend in US dollars; null or absent for none. Before each new job the
     * engine adds up what its runs cost (as reported, so a job still running counts once it
     * reports), and a ticket that spent it is stuck there (`ticketBudget`). A running job is
     * never stopped by it.
     */
    readonly budgetUsd?: number | null;
    /**
     * What its sub-tickets' runs cost so far, in US dollars: it counts toward its max spend.
     */
    readonly subTicketSpentUsd?: number;
}

/** How often a Wait on sub-tickets looks at them, in seconds. */
export const SUB_TICKETS_LOOK_SECONDS = 3;

/** Whether a sub-ticket is over for its parent's wait: done, stopped or stuck. */
export const isSubTicketSettled = (status: TicketStatus): boolean =>
    status === TicketStatus.enum.done ||
    status === TicketStatus.enum.stopped ||
    status === TicketStatus.enum.stuck;

/** Something that happened to a ticket. */
export type EngineEvent =
    | { readonly type: 'start' }
    /** A worker claimed the job of the run. */
    | { readonly type: 'jobClaimed'; readonly runId: string }
    /** The agent of the run asked a person; `inboxItemId` is the question's Inbox item. */
    | {
          readonly type: 'jobAsked';
          readonly runId: string;
          readonly question: string;
          readonly suggestions: readonly QuestionSuggestion[];
      }
    /** A person answered the agent's question; the job goes on. */
    | { readonly type: 'jobAnswered'; readonly runId: string; readonly by: string }
    | {
          readonly type: 'jobFinished';
          readonly runId: string;
          readonly output: string;
          readonly data: OutputData;
          readonly costUsd: number | null;
          readonly turns: number | null;
          readonly sessionId: string | null;
          readonly notes: string | null;
          /** Agents and scripts: each repository's changes after the job. */
          readonly repoChanges?: readonly RepoChange[];
      }
    | {
          readonly type: 'jobFailed';
          readonly runId: string;
          readonly error: string;
          readonly costUsd: number | null;
          readonly turns: number | null;
          /** Agents: the session so far. */
          readonly sessionId?: string | null;
          /** Agents: the answer failed its checks after every try. */
          readonly invalidOutput?: boolean;
          /** Agents and scripts: each repository's changes after the job. */
          readonly repoChanges?: readonly RepoChange[];
      }
    /** The worker reported what happened inside the run (milestones, checks). */
    | { readonly type: 'jobEvents'; readonly runId: string; readonly events: readonly RunEvent[] }
    | { readonly type: 'jobLost'; readonly runId: string }
    /** A person answered a person block's question with one of its outputs. */
    | {
          readonly type: 'personAnswered';
          readonly runId: string;
          readonly output: string;
          readonly data: OutputData;
          readonly by: string;
          /**
           * Their comment for the next step; null or absent for none. The run hands it on as
           * `note` (empty when none), with `answeredBy`.
           */
          readonly note?: string | null;
      }
    /** A person runs the stuck block again. */
    | { readonly type: 'retry'; readonly by: string }
    /** A person picks the stuck block's output; a wire back is followed whatever its max. */
    | {
          readonly type: 'continue';
          readonly output: string;
          readonly data: OutputData;
          readonly by: string;
      }
    | { readonly type: 'stop'; readonly by: string }
    /**
     * A person moves on a ticket stuck on its max spend: its next job starts, after the max
     * spend was raised (checked again: still spent, it is stuck again), or `once`, whatever it
     * spent (checked again after that job).
     */
    | { readonly type: 'budgetContinue'; readonly by: string; readonly once: boolean }
    /**
     * The time a waiting Wait block asked to be looked at came (`wait.wakeAt`): it times out,
     * polls CI again, or notes that the worker is offline (`workerOnline`).
     */
    | {
          readonly type: 'wake';
          readonly workerOnline: boolean;
          /** A Wait on sub-tickets: the ticket's sub-tickets as they are now. */
          readonly subTickets?: readonly WaitSubTicket[];
      }
    /**
     * A person leaves a sub-ticket whose merge conflicted out: the others are merged, and the
     * ticket goes on.
     */
    | { readonly type: 'skipSubTicket'; readonly key: string; readonly by: string }
    /** A signed webhook call named the ticket, which waits on a webhook. */
    | { readonly type: 'hookReceived'; readonly payload: unknown }
    /**
     * A person runs a block again: the block the ticket is at ("Restart step") or an earlier
     * block of the run ("Run from this step"). What runs now is stopped (its job cancelled, its
     * Inbox items closed); the block starts a new try with the inputs the blocks before it give
     * now. Moving back marks the runs after the block's last run superseded (kept, but no longer
     * read by `@refs`); wires back are not counted. It also reopens a stuck, stopped or done
     * ticket. An agent resumes the session of the block's last run unless `fresh` (or it has
     * none); `note` goes into its prompt.
     */
    | {
          readonly type: 'rerun';
          readonly nodeId: string;
          readonly by: string;
          readonly fresh: boolean;
          readonly note: string | null;
          /** The session of the job that runs now, when its worker reported it. */
          readonly sessionId?: string | null;
          /**
           * A Conductor replan swapped the ticket's map: the block may be new (it never ran),
           * so it runs from there without the "ran in this run" rule; nothing is superseded
           * for a block that never ran.
           */
          readonly replan?: boolean;
      };

/** How many polls of a CI wait may fail in a row before the ticket is stuck. */
export const MAX_WAIT_POLL_FAILURES = 3;

/** A job to create for the project's worker. */
export interface CreateJobEffect {
    readonly type: 'createJob';
    readonly runId: string;
    readonly nodeId: string;
    readonly attempt: number;
    /** Agents: by reference as written; library blocks: by input name. */
    readonly inputs: Readonly<Record<string, ExpressionValue>>;
    /** Agents: the task instructions with their references filled in. */
    readonly task: string | null;
    /** Agents that read them: the notes of the block's last run on the ticket. */
    readonly lastRunNotes: string | null;
    /** Agents entered by a wire back that continues the session: the session to resume. */
    readonly resumeSessionId: string | null;
    /**
     * Agents entered by a wire from a person block's output whose answer has a comment: the
     * person's words, for the agent's prompt.
     */
    readonly feedback?: AgentFeedback | null;
    /** Agents entered by a wire from a Run tests block's "failed": the failures' report. */
    readonly testFailures?: AgentTestFailures | null;
    /** A CI wait's poll: the pushed commits it looks at. */
    readonly waitTargets?: readonly WaitTarget[];
    /**
     * A block whose repositories come from data: the value its reference names now (a list of
     * repository keys, or a text that holds them); undefined when it has none.
     */
    readonly reposValue?: ExpressionValue;
    /** A Wait on sub-tickets: the sub-tickets' branches to merge into the ticket's. */
    readonly mergeSubTickets?: readonly MergeSubTicket[];
    /** Agents a person started again: who, how, and their note for the agent. */
    readonly restart?: AgentRestart | null;
}

/** An Inbox item to open. */
export interface OpenInboxEffect {
    readonly type: 'openInbox';
    readonly itemId: string;
    readonly itemType: 'question' | 'stuck';
    readonly runId: string | null;
    readonly nodeId: string;
    readonly source: 'person' | 'agent' | null;
    readonly question: string | null;
    readonly suggestions: readonly QuestionSuggestion[];
    readonly reason: TicketReason | null;
}

export type EngineEffect =
    | CreateJobEffect
    | OpenInboxEffect
    /** The ticket's open Inbox items are no longer needed. */
    | { readonly type: 'closeInbox' }
    /** The ticket's jobs that are not over are no longer needed. */
    | { readonly type: 'cancelJobs' }
    /** The agent's question was answered: the answer goes onto its job. */
    | { readonly type: 'answerJob'; readonly runId: string };

/** What an event did: the new state and what to carry out; `ignored` when it changed nothing. */
export interface EngineResult {
    readonly state: TicketRunState;
    readonly effects: readonly EngineEffect[];
    readonly ignored: boolean;
}

/** The state of a ticket that has not started. */
export function initialRunState(): TicketRunState {
    return {
        status: TicketStatus.enum.waiting,
        waitingOn: TicketWaitingOn.enum.worker,
        reason: null,
        currentNodeId: null,
        loops: {},
        runs: [],
        repoChanges: [],
        pullRequests: [],
    };
}

/** The most blocks one event may pass through, a guard against a map that never stops. */
const MAX_STEPS = 500;

/** A reason with every field but those given empty. */
export function reasonOf(code: TicketReasonCode, fields: Partial<TicketReason> = {}): TicketReason {
    return {
        code,
        nodeId: null,
        nodeTitle: null,
        output: null,
        targetTitle: null,
        count: null,
        max: null,
        message: null,
        by: null,
        spentUsd: null,
        budgetUsd: null,
        subTicket: null,
        repo: null,
        files: [],
        ...fields,
    };
}

/** The title a run shows: the block's, or "Done". */
const runTitleOf = (node: PipelineNode): string =>
    nodeTitle(node) ?? (node.kind === PipelineNodeKind.enum.done ? 'Done' : node.id);

/** The value text placeholders show: a string as is, anything else as JSON. */
export const textOf = (value: ExpressionValue | undefined): string =>
    value === undefined || value === null
        ? ''
        : typeof value === 'string'
          ? value
          : JSON.stringify(value);

/** The kinds of block a person may run again ("Restart step", "Run from this step"). */
const RERUNNABLE_KINDS: ReadonlySet<PipelineNodeKind> = new Set([
    PipelineNodeKind.enum.agent,
    PipelineNodeKind.enum.block,
    PipelineNodeKind.enum.person,
    PipelineNodeKind.enum.condition,
    PipelineNodeKind.enum.push,
    PipelineNodeKind.enum.wait,
]);

/**
 * Whether a person may run the block again now: the ticket has started and is not a draft;
 * the block is one that runs (not Start, Done or a flow's Input and Output); and it is the
 * block the ticket is at, or a block on the map itself (not inside a flow) that ran in this
 * run and was not left behind by an earlier jump.
 */
export function canRerun(
    state: {
        readonly status: TicketStatus;
        readonly currentNodeId: string | null;
        readonly runs: readonly { readonly nodeId: string; readonly superseded: boolean }[];
    },
    nodes: readonly { readonly id: string; readonly kind: PipelineNodeKind }[],
    nodeId: string,
): boolean {
    if (state.status === TicketStatus.enum.draft || state.runs.length === 0) return false;
    const node = nodes.find(({ id }) => id === nodeId);
    if (node === undefined || !RERUNNABLE_KINDS.has(node.kind)) return false;
    if (nodeId === state.currentNodeId) return true;
    if (parentNodeIdOf(nodeId) !== null) return false;
    return state.runs.some((run) => run.nodeId === nodeId && !run.superseded);
}

/** Whether a run still waits for something to happen. */
export const isRunActive = (status: NodeRunRecord['status']): boolean =>
    status === NodeRunStatus.enum.queued ||
    status === NodeRunStatus.enum.running ||
    status === NodeRunStatus.enum.waiting;

/** The fields an output needs that `data` lacks (missing, null or an empty string). */
export function missingFieldsOf(output: NodeOutput, data: OutputData): string[] {
    return output.fields.filter((field) => {
        const value = data[field];
        return value === undefined || value === null || value === '';
    });
}

/** Moves a ticket on by one event. */
export function advanceTicket(
    graph: PipelineGraph,
    state: TicketRunState,
    event: EngineEvent,
    context: EngineContext,
): EngineResult {
    return new Engine(graph, state, context).apply(event);
}

class Engine {
    private readonly state: {
        status: TicketRunState['status'];
        waitingOn: TicketRunState['waitingOn'];
        reason: TicketRunState['reason'];
        currentNodeId: string | null;
        loops: Record<string, number>;
        runs: NodeRunRecord[];
        repoChanges: RepoChange[];
        pullRequests: PushedBranch[];
    };
    private readonly effects: EngineEffect[] = [];
    private readonly nodes: ReadonlyMap<string, PipelineNode>;
    private readonly loopIds: ReadonlySet<string>;
    private steps = 0;
    /** The next job starts whatever the ticket spent: a person said "Continue once". */
    private budgetWaived = false;
    /** A person runs this block again: the next run of it notes how (`rerun`). */
    private rerunning: {
        readonly nodeId: string;
        readonly kind: RerunKind;
        readonly by: string;
        readonly fresh: boolean;
        readonly note: string | null;
        readonly sessionId: string | null;
    } | null = null;

    private readonly graph: PipelineGraph;

    constructor(
        graph: PipelineGraph,
        state: TicketRunState,
        private readonly context: EngineContext,
    ) {
        this.graph = runGraphOf(graph, context.catalog);
        this.state = {
            status: state.status,
            waitingOn: state.waitingOn,
            reason: state.reason,
            currentNodeId: state.currentNodeId,
            loops: { ...state.loops },
            runs: state.runs.map((run) => ({ ...run })),
            repoChanges: [...state.repoChanges],
            pullRequests: [...state.pullRequests],
        };
        this.nodes = new Map(this.graph.nodes.map((node) => [node.id, node]));
        this.loopIds = loopEdgeIds(this.graph);
    }

    apply(event: EngineEvent): EngineResult {
        const applied = this.dispatch(event);
        return { state: { ...this.state }, effects: this.effects, ignored: !applied };
    }

    /** Carries the event out; false when it does not apply to the ticket as it is. */
    private dispatch(event: EngineEvent): boolean {
        // A person may run a block again on a ticket that is over too: it reopens the run.
        if (event.type === 'rerun') return this.rerun(event);
        const finished =
            this.state.status === TicketStatus.enum.done ||
            this.state.status === TicketStatus.enum.stopped ||
            this.state.status === TicketStatus.enum.draft;
        if (finished) return false;
        switch (event.type) {
            case 'start': {
                if (this.state.runs.length > 0) return false;
                const start = this.graph.nodes.find(
                    ({ kind }) => kind === PipelineNodeKind.enum.start,
                );
                if (start === undefined) {
                    this.stop(reasonOf(TicketReasonCode.enum.unwiredOutput));
                    return true;
                }
                this.enter(start);
                return true;
            }
            case 'jobClaimed': {
                const run = this.activeRun(event.runId);
                // A wait's poll job: the ticket goes on waiting.
                if (run === null || run.status !== NodeRunStatus.enum.queued) return false;
                run.status = NodeRunStatus.enum.running;
                this.setStatus(TicketStatus.enum.running, null);
                return true;
            }
            case 'jobAsked': {
                const run = this.activeRun(event.runId);
                if (run === null) return false;
                run.status = NodeRunStatus.enum.waiting;
                run.inboxItemId = this.context.newId();
                this.setStatus(TicketStatus.enum.waiting, TicketWaitingOn.enum.person);
                this.effects.push({
                    type: 'openInbox',
                    itemId: run.inboxItemId,
                    itemType: 'question',
                    runId: run.id,
                    nodeId: run.nodeId,
                    source: 'agent',
                    question: event.question,
                    suggestions: event.suggestions,
                    reason: null,
                });
                return true;
            }
            case 'jobAnswered': {
                const run = this.activeRun(event.runId);
                if (run === null || run.status !== NodeRunStatus.enum.waiting) return false;
                run.status = NodeRunStatus.enum.running;
                run.inboxItemId = null;
                this.setStatus(TicketStatus.enum.running, null);
                this.effects.push({ type: 'answerJob', runId: run.id });
                return true;
            }
            case 'jobFinished':
                return this.jobFinished(event);
            case 'jobEvents': {
                const run = this.activeRun(event.runId);
                if (run === null || event.events.length === 0) return false;
                run.events = [...run.events, ...event.events].slice(-MAX_RUN_EVENTS);
                return true;
            }
            case 'jobFailed': {
                const run = this.activeRun(event.runId);
                const node = run === null ? undefined : this.nodes.get(run.nodeId);
                if (run === null || node === undefined) return false;
                if (node.kind === PipelineNodeKind.enum.wait && node.mode === 'subTickets')
                    return this.mergeFailed(node, run, event.error);
                if (node.kind === PipelineNodeKind.enum.wait)
                    return this.pollFailed(run, event.error);
                run.costUsd = event.costUsd;
                run.turns = event.turns;
                if (event.sessionId) run.sessionId = event.sessionId;
                this.noteRepoChanges(run, event.repoChanges);
                if (node.kind === PipelineNodeKind.enum.push) {
                    this.finishRun(run, FAILED_OUTPUT_KEY, { error: event.error, repo: null });
                    run.error = event.error;
                    this.follow(node, FAILED_OUTPUT_KEY, false);
                    return true;
                }
                if (node.kind === PipelineNodeKind.enum.block) {
                    this.finishRun(run, FAILED_OUTPUT_KEY, { error: event.error });
                    run.error = event.error;
                    this.follow(node, FAILED_OUTPUT_KEY, false);
                    return true;
                }
                this.stick(
                    run,
                    reasonOf(
                        event.invalidOutput === true
                            ? TicketReasonCode.enum.invalidOutput
                            : TicketReasonCode.enum.jobFailed,
                        { nodeId: node.id, nodeTitle: run.title, message: event.error },
                    ),
                    event.error,
                );
                return true;
            }
            case 'jobLost': {
                const run = this.activeRun(event.runId);
                if (run === null) return false;
                if (run.wait !== null) {
                    // A lost poll: the wait looks again at its next time.
                    run.wait = { ...run.wait, pollOut: false };
                    return true;
                }
                this.stick(
                    run,
                    reasonOf(TicketReasonCode.enum.lostJob, {
                        nodeId: run.nodeId,
                        nodeTitle: run.title,
                    }),
                    'The worker stopped reporting on this job.',
                );
                this.effects.push({ type: 'cancelJobs' });
                return true;
            }
            case 'personAnswered': {
                const run = this.activeRun(event.runId);
                const node = run === null ? undefined : this.nodes.get(run.nodeId);
                if (run === null || node?.kind !== PipelineNodeKind.enum.person) return false;
                if (!node.outputs.some(({ key }) => key === event.output)) return false;
                this.finishRun(run, event.output, {
                    ...event.data,
                    [PERSON_NOTE_FIELD]: event.note?.trim() ?? '',
                    [PERSON_ANSWERED_BY_FIELD]: event.by,
                });
                run.decidedBy = event.by;
                run.inboxItemId = null;
                this.follow(node, event.output, false);
                return true;
            }
            case 'retry': {
                const node = this.stuckNode();
                if (node === null) return false;
                if (this.state.reason?.code === TicketReasonCode.enum.mergeConflict)
                    return this.mergeAgain(node, null);
                this.effects.push({ type: 'closeInbox' }, { type: 'cancelJobs' });
                this.state.reason = null;
                this.enter(node);
                return true;
            }
            case 'skipSubTicket': {
                const node = this.stuckNode();
                if (
                    node === null ||
                    this.state.reason?.code !== TicketReasonCode.enum.mergeConflict
                )
                    return false;
                return this.mergeAgain(node, event.key);
            }
            case 'continue':
                return this.continueAlong(event);
            case 'budgetContinue': {
                const node = this.stuckNode();
                if (node === null || this.state.reason?.code !== TicketReasonCode.enum.ticketBudget)
                    return false;
                this.effects.push({ type: 'closeInbox' });
                this.state.reason = null;
                this.budgetWaived = event.once;
                this.enter(node);
                return true;
            }
            case 'wake':
                return this.wake(event.workerOnline, event.subTickets ?? null);
            case 'hookReceived':
                return this.hookReceived(event.payload);
            case 'stop': {
                const current = this.currentRun();
                if (
                    current !== null &&
                    (isRunActive(current.status) || current.status === 'stuck')
                ) {
                    current.status = NodeRunStatus.enum.stopped;
                    current.finishedAt = this.context.now;
                }
                for (const parentId of ancestorNodeIdsOf(this.state.currentNodeId ?? '')) {
                    const parent = this.lastRunOf(parentId);
                    if (parent !== undefined && isRunActive(parent.status)) {
                        parent.status = NodeRunStatus.enum.stopped;
                        parent.finishedAt = this.context.now;
                    }
                }
                this.stop(reasonOf(TicketReasonCode.enum.stoppedByPerson, { by: event.by }));
                return true;
            }
        }
    }

    /** "Restart step" and "Run from this step" (see the `rerun` event). */
    private rerun(event: Extract<EngineEvent, { type: 'rerun' }>): boolean {
        const node = this.nodes.get(event.nodeId);
        const replan = event.replan === true;
        const neverRan =
            replan &&
            !this.state.runs.some((run) => run.nodeId === event.nodeId && !run.superseded);
        if (
            node === undefined ||
            (!canRerun(this.state, this.graph.nodes, event.nodeId) &&
                !(neverRan && this.state.status !== TicketStatus.enum.draft))
        )
            return false;
        const kind: RerunKind = event.nodeId === this.state.currentNodeId ? 'restart' : 'runFrom';
        const current = this.currentRun();
        let from: NodeRunRecord | undefined;
        let fromIndex = -1;
        if (kind === 'runFrom' && !neverRan) {
            let index = this.state.runs.length - 1;
            while (index >= 0) {
                const run = this.state.runs[index];
                if (run !== undefined && run.nodeId === node.id && !run.superseded) break;
                index -= 1;
            }
            from = this.state.runs[index];
            if (from === undefined) return false;
            fromIndex = index;
        }
        const stopped = { by: event.by, kind };
        if (current !== null && (isRunActive(current.status) || current.status === 'stuck')) {
            current.status = NodeRunStatus.enum.stopped;
            current.finishedAt = this.context.now;
            current.stoppedBy = stopped;
            if (event.sessionId) current.sessionId = event.sessionId;
            if (current.wait !== null) current.wait = { ...current.wait, pollOut: false };
        }
        // Leaving a flow (or running a flow's block again from outside it) stops the flow too.
        const keep = new Set(kind === 'restart' ? ancestorNodeIdsOf(node.id) : []);
        for (const parentId of ancestorNodeIdsOf(this.state.currentNodeId ?? '')) {
            const parent = this.lastRunOf(parentId);
            if (keep.has(parentId)) {
                // A flow stopped with its ticket runs again with its block.
                if (parent?.status === NodeRunStatus.enum.stopped) {
                    parent.status = NodeRunStatus.enum.running;
                    parent.finishedAt = null;
                }
                continue;
            }
            if (parent !== undefined && isRunActive(parent.status)) {
                parent.status = NodeRunStatus.enum.stopped;
                parent.finishedAt = this.context.now;
                parent.stoppedBy = stopped;
            }
        }
        // The runs after the block's last run are left behind: kept, never read again.
        if (fromIndex !== -1) {
            for (const later of this.state.runs.slice(fromIndex + 1)) later.superseded = true;
        }
        this.effects.push({ type: 'closeInbox' }, { type: 'cancelJobs' });
        this.state.reason = null;
        const sessionId =
            kind === 'restart'
                ? (event.sessionId ?? current?.sessionId ?? null)
                : (from?.sessionId ?? null);
        const fresh = event.fresh || sessionId === null;
        this.rerunning = {
            nodeId: node.id,
            kind,
            by: event.by,
            fresh,
            note: event.note?.trim() ? event.note.trim() : null,
            sessionId: fresh ? null : sessionId,
        };
        this.enter(node);
        this.rerunning = null;
        return true;
    }

    private jobFinished(event: Extract<EngineEvent, { type: 'jobFinished' }>): boolean {
        const run = this.activeRun(event.runId);
        const node = run === null ? undefined : this.nodes.get(run.nodeId);
        if (run === null || node === undefined) return false;
        if (node.kind === PipelineNodeKind.enum.wait && node.mode === 'subTickets') {
            this.noteRepoChanges(run, event.repoChanges);
            return this.merged(node, run, event.output, event.data);
        }
        if (node.kind === PipelineNodeKind.enum.wait) return this.polled(node, run, event.data);
        run.costUsd = event.costUsd;
        run.turns = event.turns;
        run.sessionId = event.sessionId;
        run.notes = event.notes;
        this.noteRepoChanges(run, event.repoChanges);
        const output = nodeOutputs(node, this.context.catalog).find(
            ({ key }) => key === event.output,
        );
        const missing = output === undefined ? [] : missingFieldsOf(output, event.data);
        if (output !== undefined && missing.length === 0) {
            this.finishRun(run, output.key, event.data);
            if (node.kind === PipelineNodeKind.enum.push && output.key === PUSH_OUTPUT_PUSHED) {
                this.notePushed(event.data);
            }
            this.follow(node, output.key, false);
            return true;
        }
        const message =
            output === undefined
                ? `It finished with "${event.output}", which is not one of the block's outputs.`
                : `It finished with "${output.label}" without ${missing.join(', ')}.`;
        if (node.kind === PipelineNodeKind.enum.block || node.kind === PipelineNodeKind.enum.push) {
            this.finishRun(
                run,
                FAILED_OUTPUT_KEY,
                node.kind === PipelineNodeKind.enum.push
                    ? { error: message, repo: null }
                    : { error: message },
            );
            run.error = message;
            this.follow(node, FAILED_OUTPUT_KEY, false);
            return true;
        }
        run.output = output?.key ?? null;
        run.data = event.data;
        this.stick(
            run,
            reasonOf(TicketReasonCode.enum.invalidOutput, {
                nodeId: node.id,
                nodeTitle: run.title,
                output: event.output,
                message,
            }),
            message,
        );
        return true;
    }

    private continueAlong(event: Extract<EngineEvent, { type: 'continue' }>): boolean {
        const node = this.stuckNode();
        // A ticket stuck on its max spend has not run the block: it has no output to pick.
        if (node === null || this.state.reason?.code === TicketReasonCode.enum.ticketBudget)
            return false;
        const output = nodeOutputs(node, this.context.catalog).find(
            ({ key }) => key === event.output,
        );
        if (output === undefined) return false;
        this.effects.push({ type: 'closeInbox' }, { type: 'cancelJobs' });
        this.state.reason = null;
        const run = this.currentRun();
        if (run !== null && run.nodeId === node.id && run.status === NodeRunStatus.enum.stuck) {
            this.finishRun(run, output.key, event.data);
            run.error = null;
        } else if (run !== null && run.nodeId === node.id) {
            // A run that finished before its wire back was used up: the person's pick replaces it.
            run.output = output.key;
            run.data = { ...event.data };
            run.status = isFailedOutput(node, output.key)
                ? NodeRunStatus.enum.failed
                : NodeRunStatus.enum.passed;
        }
        if (run !== null) run.decidedBy = event.by;
        this.follow(node, output.key, true);
        return true;
    }

    /**
     * Keeps what a job reported of the repositories on its run, and as the ticket's latest view
     * of each repository it names.
     */
    private noteRepoChanges(run: NodeRunRecord, changes: readonly RepoChange[] | undefined) {
        if (changes === undefined || changes.length === 0) return;
        run.repoChanges = changes.map((change) => ({ ...change }));
        const byKey = new Map(this.state.repoChanges.map((change) => [change.key, change]));
        for (const change of changes) byKey.set(change.key, { ...change });
        this.state.repoChanges = [...byKey.values()];
    }

    /** The run with this id, when it is the ticket's current one and still waits for its job. */
    private activeRun(runId: string): NodeRunRecord | null {
        const run = this.currentRun();
        if (run === null || run.id !== runId || !isRunActive(run.status)) return null;
        return run;
    }

    /** The last run of the block the ticket is at. */
    private currentRun(): NodeRunRecord | null {
        for (let index = this.state.runs.length - 1; index >= 0; index -= 1) {
            const run = this.state.runs[index];
            if (run !== undefined && run.nodeId === this.state.currentNodeId) return run;
        }
        return null;
    }

    /** The block a stuck ticket is at; null when the ticket is not stuck. */
    private stuckNode(): PipelineNode | null {
        if (this.state.status !== TicketStatus.enum.stuck) return null;
        return this.nodes.get(this.state.currentNodeId ?? '') ?? null;
    }

    private setStatus(status: TicketRunState['status'], waitingOn: TicketRunState['waitingOn']) {
        this.state.status = status;
        this.state.waitingOn = waitingOn;
    }

    private finishRun(run: NodeRunRecord, output: string, data: OutputData): void {
        const node = this.nodes.get(run.nodeId);
        run.output = output;
        run.data = { ...data };
        run.status =
            node !== undefined && isFailedOutput(node, output)
                ? NodeRunStatus.enum.failed
                : NodeRunStatus.enum.passed;
        run.finishedAt = this.context.now;
        if (run.wait !== null) run.wait = { ...run.wait, pollOut: false };
    }

    /**
     * Leaves the ticket stuck at its block, with an Inbox item; `markRun` false keeps the run's
     * own status (a run that finished, whose wire back was used up).
     */
    private stick(
        run: NodeRunRecord | null,
        reason: TicketReason,
        error: string | null,
        markRun = true,
    ): void {
        if (run !== null && markRun) {
            run.status = NodeRunStatus.enum.stuck;
            run.error = error;
            run.finishedAt = this.context.now;
        }
        this.state.reason = reason;
        this.setStatus(TicketStatus.enum.stuck, null);
        const itemId = this.context.newId();
        if (run !== null) run.inboxItemId = itemId;
        this.effects.push({
            type: 'openInbox',
            itemId,
            itemType: 'stuck',
            runId: run?.id ?? null,
            nodeId: reason.nodeId ?? this.state.currentNodeId ?? '',
            source: null,
            question: null,
            suggestions: [],
            reason,
        });
    }

    private stop(reason: TicketReason): void {
        this.state.reason = reason;
        this.setStatus(TicketStatus.enum.stopped, null);
        this.effects.push({ type: 'closeInbox' }, { type: 'cancelJobs' });
    }

    /** What the ticket's runs cost so far, as reported, in US dollars. */
    private spentUsd(): number {
        const total =
            this.state.runs.reduce((sum, { costUsd }) => sum + (costUsd ?? 0), 0) +
            (this.context.subTicketSpentUsd ?? 0);
        return Math.round(total * 10_000) / 10_000;
    }

    /**
     * Before a new job of `node`: when the ticket spent its max spend, it is stuck there
     * (`ticketBudget`), with no run of the block, and true; false otherwise. "Continue once"
     * waives the check for this one job.
     */
    private stuckOnBudget(node: PipelineNode): boolean {
        if (this.budgetWaived) {
            this.budgetWaived = false;
            return false;
        }
        const budget = this.context.budgetUsd ?? null;
        if (budget === null) return false;
        const spent = this.spentUsd();
        if (spent < budget) return false;
        this.state.currentNodeId = node.id;
        this.stick(
            null,
            reasonOf(TicketReasonCode.enum.ticketBudget, {
                nodeId: node.id,
                nodeTitle: runTitleOf(node),
                spentUsd: Math.round(spent * 100) / 100,
                budgetUsd: budget,
            }),
            null,
        );
        return true;
    }

    /** Starts a new run of the block. */
    private newRun(node: PipelineNode, status: NodeRunRecord['status']): NodeRunRecord {
        const attempt = this.state.runs.filter(({ nodeId }) => nodeId === node.id).length + 1;
        const run: NodeRunRecord = {
            id: this.context.newId(),
            nodeId: node.id,
            kind: node.kind,
            title: runTitleOf(node),
            attempt,
            status,
            startedAt: this.context.now,
            finishedAt: null,
            output: null,
            data: null,
            error: null,
            costUsd: null,
            turns: null,
            sessionId: null,
            notes: null,
            jobId: null,
            inboxItemId: null,
            decidedBy: null,
            events: [],
            repoChanges: null,
            wait: null,
            agentId: null,
            agentVersion: null,
            agentCommandsMode: null,
            agentSource: null,
            rerun: null,
            stoppedBy: null,
            superseded: false,
        };
        const rerun = this.rerunning;
        if (rerun !== null && rerun.nodeId === node.id) {
            run.rerun = {
                kind: rerun.kind,
                by: rerun.by,
                fresh: rerun.fresh,
                note: rerun.note,
                at: this.context.now,
            };
        }
        this.state.runs.push(run);
        this.state.currentNodeId = node.id;
        return run;
    }

    /** Leaves `node` along `output`: to the wire's target, or stops when there is none. */
    private follow(node: PipelineNode, output: string, beyondMax: boolean): void {
        const edge = this.graph.edges.find(
            ({ source, sourceOutput, target }) =>
                source === node.id && sourceOutput === output && this.nodes.has(target),
        );
        const target = edge === undefined ? undefined : this.nodes.get(edge.target);
        if (edge === undefined || target === undefined) {
            const parentId = parentNodeIdOf(node.id);
            if (parentId !== null) {
                const error = this.lastRunOf(node.id)?.error;
                this.failSub(
                    parentId,
                    output === FAILED_OUTPUT_KEY && error
                        ? `${runTitleOf(node)} failed: ${error}`
                        : `${runTitleOf(node)} finished with "${output}", which goes nowhere in the flow.`,
                );
                return;
            }
            if (node.kind === PipelineNodeKind.enum.start) {
                // Nothing is wired to the entry point: there is no block to run.
                this.stop(reasonOf(TicketReasonCode.enum.noBlocks, { nodeId: node.id }));
                return;
            }
            this.stop(
                reasonOf(TicketReasonCode.enum.unwiredOutput, {
                    nodeId: node.id,
                    nodeTitle: runTitleOf(node),
                    output,
                }),
            );
            return;
        }
        if (this.loopIds.has(edge.id)) {
            const count = (this.state.loops[edge.id] ?? 0) + 1;
            this.state.loops[edge.id] = count;
            const max = edge.maxLoops ?? 0;
            if (count > max && !beyondMax) {
                this.stick(
                    this.currentRun(),
                    reasonOf(TicketReasonCode.enum.loopLimit, {
                        nodeId: node.id,
                        nodeTitle: runTitleOf(node),
                        output,
                        targetTitle: runTitleOf(target),
                        count,
                        max,
                    }),
                    null,
                    false,
                );
                return;
            }
        }
        this.enter(target, edge);
    }

    /**
     * Arrives at a block: runs it here, or hands it to a worker or a person. `via` is the wire
     * it came along, if any: a wire back to an agent block gives it the notes of its last run,
     * and the session to resume when the wire continues the session.
     */
    private enter(node: PipelineNode, via?: PipelineEdge): void {
        this.steps += 1;
        if (this.steps > MAX_STEPS) {
            this.stick(
                this.currentRun(),
                reasonOf(TicketReasonCode.enum.conditionError, {
                    nodeId: node.id,
                    nodeTitle: runTitleOf(node),
                    message: 'The ticket went round the map too many times without stopping.',
                }),
                null,
                false,
            );
            return;
        }
        switch (node.kind) {
            case PipelineNodeKind.enum.start: {
                const run = this.newRun(node, NodeRunStatus.enum.running);
                this.finishRun(run, START_OUTPUT_KEY, {
                    key: this.context.ticket.key ?? '',
                    title: this.context.ticket.title,
                    description: this.context.ticket.description,
                    type: this.context.ticket.type ?? null,
                    labels: [...(this.context.ticket.labels ?? [])],
                    repos: [...(this.context.ticket.repos ?? [])],
                });
                this.follow(node, START_OUTPUT_KEY, false);
                return;
            }
            case PipelineNodeKind.enum.done: {
                const run = this.newRun(node, NodeRunStatus.enum.passed);
                run.finishedAt = this.context.now;
                this.state.reason = null;
                this.setStatus(TicketStatus.enum.done, null);
                this.effects.push({ type: 'closeInbox' });
                return;
            }
            case PipelineNodeKind.enum.agent: {
                if (this.stuckOnBudget(node)) return;
                const back = via !== undefined && this.loopIds.has(via.id);
                const last = this.lastRunOf(node.id);
                const rerun = this.rerunning?.nodeId === node.id ? this.rerunning : null;
                const run = this.newRun(node, NodeRunStatus.enum.queued);
                this.setStatus(TicketStatus.enum.waiting, TicketWaitingOn.enum.worker);
                this.effects.push({
                    type: 'createJob',
                    runId: run.id,
                    nodeId: node.id,
                    attempt: run.attempt,
                    inputs: Object.fromEntries(
                        node.inputs.map((ref) => [ref, this.valueOfRef(ref, node.id) ?? null]),
                    ),
                    task: this.fill(node.instructions, node.id),
                    lastRunNotes: node.lastRunNotes || back ? this.lastNotesOf(node, run) : null,
                    resumeSessionId:
                        rerun !== null
                            ? rerun.sessionId
                            : back && via.returnMode === 'resume'
                              ? (last?.sessionId ?? null)
                              : null,
                    feedback: this.feedbackVia(via),
                    testFailures: this.testFailuresVia(via),
                    restart:
                        rerun === null
                            ? null
                            : {
                                  kind: rerun.kind,
                                  by: rerun.by,
                                  resumed: rerun.sessionId !== null,
                                  note: rerun.note ?? '',
                              },
                    ...this.reposValueOf(node),
                });
                return;
            }
            case PipelineNodeKind.enum.block: {
                const sub =
                    node.blockId === null
                        ? undefined
                        : this.context.catalog.blocks.get(node.blockId)?.graph;
                if (sub !== undefined && flowDepthOf(node.id) < MAX_FLOW_DEPTH) {
                    this.enterSub(node, sub);
                    return;
                }
                if (this.stuckOnBudget(node)) return;
                const run = this.newRun(node, NodeRunStatus.enum.queued);
                this.setStatus(TicketStatus.enum.waiting, TicketWaitingOn.enum.worker);
                this.effects.push({
                    type: 'createJob',
                    runId: run.id,
                    nodeId: node.id,
                    attempt: run.attempt,
                    inputs: Object.fromEntries(
                        node.inputs.map(({ name, value }) => [name, this.fill(value, node.id)]),
                    ),
                    task: null,
                    lastRunNotes: null,
                    resumeSessionId: null,
                    ...this.reposValueOf(node),
                });
                return;
            }
            case PipelineNodeKind.enum.person: {
                const run = this.newRun(node, NodeRunStatus.enum.waiting);
                run.inboxItemId = this.context.newId();
                this.setStatus(TicketStatus.enum.waiting, TicketWaitingOn.enum.person);
                this.effects.push({
                    type: 'openInbox',
                    itemId: run.inboxItemId,
                    itemType: 'question',
                    runId: run.id,
                    nodeId: node.id,
                    source: 'person',
                    question: this.fill(node.question, node.id),
                    suggestions: [],
                    reason: null,
                });
                return;
            }
            case PipelineNodeKind.enum.condition: {
                const run = this.newRun(node, NodeRunStatus.enum.running);
                let output: string;
                try {
                    const scope = parentNodeIdOf(node.id);
                    const resolve = (title: string, field: string) =>
                        this.valueOf(title, field, scope);
                    if (node.branches.length > 0) {
                        output =
                            node.branches.find(({ expression }) =>
                                evaluateCondition(expression, resolve),
                            )?.key ?? CONDITION_OTHER_KEY;
                    } else {
                        output = evaluateCondition(node.expression, resolve)
                            ? CONDITION_YES_KEY
                            : CONDITION_NO_KEY;
                    }
                } catch (error) {
                    const message =
                        error instanceof ConditionExpressionError
                            ? error.message
                            : 'The expression could not be worked out.';
                    this.stick(
                        run,
                        reasonOf(TicketReasonCode.enum.conditionError, {
                            nodeId: node.id,
                            nodeTitle: node.title,
                            message,
                        }),
                        message,
                    );
                    return;
                }
                this.finishRun(run, output, {});
                this.follow(node, output, false);
                return;
            }
            case PipelineNodeKind.enum.push: {
                if (this.stuckOnBudget(node)) return;
                const run = this.newRun(node, NodeRunStatus.enum.queued);
                this.setStatus(TicketStatus.enum.waiting, TicketWaitingOn.enum.worker);
                this.effects.push({
                    type: 'createJob',
                    runId: run.id,
                    nodeId: node.id,
                    attempt: run.attempt,
                    inputs: {
                        title: this.fill(node.prTitle, node.id).trim(),
                        body: this.fill(node.prBody, node.id),
                    },
                    task: null,
                    lastRunNotes: null,
                    resumeSessionId: null,
                });
                return;
            }
            case PipelineNodeKind.enum.wait:
                this.enterWait(node);
                return;
            case PipelineNodeKind.enum.input: {
                // Entered by its sub-pipeline only (`enterSub`).
                return;
            }
            case PipelineNodeKind.enum.output:
                this.leaveSub(node);
                return;
        }
    }

    /** A time `seconds` after now, as an ISO 8601 instant. */
    private later(seconds: number): string {
        return new Date(Date.parse(this.context.now) + seconds * 1000).toISOString();
    }

    /** The earlier of two ISO 8601 instants. */
    private static earlier(a: string, b: string): string {
        return Date.parse(a) <= Date.parse(b) ? a : b;
    }

    /**
     * Arrives at a Wait block: the ticket waits, with no job, until the run's `wakeAt`. A CI
     * wait waits on the branches the ticket pushed last and looks at them at once; one with
     * nothing pushed is stuck.
     */
    private enterWait(node: WaitNode): void {
        const run = this.newRun(node, NodeRunStatus.enum.waiting);
        this.setStatus(TicketStatus.enum.waiting, node.mode);
        if (node.mode === 'subTickets') {
            // It looks at the sub-tickets at once, then every few seconds; it never times out.
            run.wait = {
                ...emptyWaitOf('subTickets', this.later(MAX_WAIT_SECONDS), this.context.now),
            };
            return;
        }
        const deadlineAt = this.later(
            node.mode === 'timer' ? node.timerSeconds : node.timeoutSeconds,
        );
        const targets: WaitTarget[] = this.state.pullRequests.map(
            ({ repo, branch, headSha, remote, github }) => ({
                repo,
                branch,
                sha: headSha,
                remote,
                github,
            }),
        );
        run.wait = {
            mode: node.mode,
            deadlineAt,
            wakeAt: node.mode === 'ci' ? this.context.now : deadlineAt,
            targets: node.mode === 'ci' ? targets : [],
            runs: [],
            polls: 0,
            pollOut: false,
            failures: 0,
            lastError: null,
            workerOffline: false,
            hookToken: node.mode === 'webhook' ? node.hookToken : null,
            subTickets: [],
            skipped: [],
            merged: [],
        };
        if (node.mode === 'ci' && targets.length === 0) {
            const message = 'Nothing was pushed to wait for: put a Push & PR block before it.';
            this.stick(
                run,
                reasonOf(TicketReasonCode.enum.waitFailed, {
                    nodeId: node.id,
                    nodeTitle: node.title,
                    message,
                }),
                message,
            );
        }
    }

    /** The Wait block the ticket waits at, and its run; null when it waits on nothing else. */
    private waitingRun(): { node: WaitNode; run: NodeRunRecord; wait: WaitState } | null {
        if (this.state.status !== TicketStatus.enum.waiting) return null;
        const run = this.currentRun();
        const node = this.nodes.get(this.state.currentNodeId ?? '');
        if (run === null || node?.kind !== PipelineNodeKind.enum.wait) return null;
        if (run.status !== NodeRunStatus.enum.waiting || run.wait === null) return null;
        return { node, run, wait: run.wait };
    }

    /**
     * The wait's time came: past its deadline it times out (its poll job, if out, is cancelled);
     * a timer is done; a CI wait polls when no poll is out and the worker is online, and looks
     * again a poll interval later either way.
     */
    private wake(workerOnline: boolean, subTickets: readonly WaitSubTicket[] | null): boolean {
        const waiting = this.waitingRun();
        if (waiting === null) return false;
        const { node, run, wait } = waiting;
        if (node.mode === 'subTickets') return this.lookAtSubTickets(node, run, wait, subTickets);
        const now = this.context.now;
        if (Date.parse(now) >= Date.parse(wait.deadlineAt)) {
            if (wait.pollOut) this.effects.push({ type: 'cancelJobs' });
            if (node.mode === 'timer') {
                this.finishRun(run, WAIT_OUTPUT_DONE, {});
                this.follow(node, WAIT_OUTPUT_DONE, false);
                return true;
            }
            this.finishRun(
                run,
                WAIT_OUTPUT_TIMED_OUT,
                node.mode === 'ci' ? { runs: wait.runs.map(runSummaryOf) } : {},
            );
            this.follow(node, WAIT_OUTPUT_TIMED_OUT, false);
            return true;
        }
        if (node.mode !== 'ci') {
            run.wait = { ...wait, wakeAt: wait.deadlineAt };
            return true;
        }
        const next = Engine.earlier(this.later(node.pollSeconds), wait.deadlineAt);
        if (wait.pollOut || !workerOnline) {
            run.wait = { ...wait, workerOffline: !workerOnline, wakeAt: next };
            return true;
        }
        run.wait = {
            ...wait,
            workerOffline: false,
            pollOut: true,
            polls: wait.polls + 1,
            wakeAt: next,
        };
        this.effects.push({
            type: 'createJob',
            runId: run.id,
            nodeId: node.id,
            attempt: run.attempt,
            inputs: {},
            task: null,
            lastRunNotes: null,
            resumeSessionId: null,
            waitTargets: wait.targets,
        });
        return true;
    }

    /**
     * A Wait on sub-tickets looks at them (those `subTicketsFrom` made, or all): while one is
     * not over it looks again a few seconds later; once one was stopped or is stuck it finishes
     * Some failed; once every one is done, a job merges their branches into the ticket's.
     * None at all is All done at once.
     */
    private lookAtSubTickets(
        node: WaitNode,
        run: NodeRunRecord,
        wait: WaitState,
        subTickets: readonly WaitSubTicket[] | null,
    ): boolean {
        const wakeAt = this.later(SUB_TICKETS_LOOK_SECONDS);
        if (subTickets === null) {
            run.wait = { ...wait, wakeAt };
            return true;
        }
        const mine = subTickets
            .filter(
                ({ createdByNodeId }) =>
                    node.subTicketsFrom === null || createdByNodeId === node.subTicketsFrom,
            )
            .map((one) => ({ ...one, repos: [...one.repos] }));
        run.wait = { ...wait, subTickets: mine, wakeAt };
        if (wait.pollOut) return true;
        if (mine.some(({ status }) => !isSubTicketSettled(status))) return true;
        if (mine.some(({ status }) => status !== TicketStatus.enum.done)) {
            this.finishRun(run, FAILED_OUTPUT_KEY, {
                [WAIT_SUB_TICKETS_FIELD]: subTicketsData(mine),
            });
            this.follow(node, FAILED_OUTPUT_KEY, false);
            return true;
        }
        this.mergeSubTickets(node, run);
        return true;
    }

    /**
     * Asks for a job that merges every done sub-ticket's branch (but those skipped or merged
     * already) into the ticket's; with nothing to merge the wait is All done.
     */
    private mergeSubTickets(node: WaitNode, run: NodeRunRecord): void {
        const wait = run.wait;
        if (wait === null) return;
        const toMerge = wait.subTickets.filter(
            ({ key, repos }) =>
                !wait.skipped.includes(key) && !wait.merged.includes(key) && repos.length > 0,
        );
        if (toMerge.length === 0) {
            this.finishRun(run, WAIT_OUTPUT_DONE, {
                [WAIT_SUB_TICKETS_FIELD]: subTicketsData(wait.subTickets, wait.skipped),
            });
            this.follow(node, WAIT_OUTPUT_DONE, false);
            return;
        }
        run.wait = { ...wait, pollOut: true, wakeAt: this.later(SUB_TICKETS_LOOK_SECONDS) };
        this.effects.push({
            type: 'createJob',
            runId: run.id,
            nodeId: node.id,
            attempt: run.attempt,
            inputs: {},
            task: null,
            lastRunNotes: null,
            resumeSessionId: null,
            mergeSubTickets: toMerge.map(({ key, title, branch, repos }) => ({
                key,
                title,
                branch,
                repos: [...repos],
            })),
        });
    }

    /**
     * The merge job's answer: every branch merged (All done), or one conflicted — the ticket
     * is stuck with the sub-ticket, its repository and the files, for a person to retry, skip
     * that sub-ticket or stop.
     */
    private merged(node: WaitNode, run: NodeRunRecord, output: string, data: OutputData): boolean {
        const wait = run.wait;
        if (wait === null) return false;
        const parsed = MergeResult.safeParse(data);
        if (!parsed.success || (output !== MERGE_OUTPUT_MERGED && output !== MERGE_OUTPUT_CONFLICT))
            return this.mergeFailed(
                node,
                run,
                'The worker answered the merge with data Landed cannot read.',
            );
        const merged = [...new Set([...wait.merged, ...parsed.data.merged])];
        run.wait = { ...wait, pollOut: false, merged };
        const conflict = parsed.data.conflict;
        if (output === MERGE_OUTPUT_CONFLICT && conflict !== null) {
            const shown = conflict.files.slice(0, 10).join(', ');
            const message = `Merging ${conflict.subTicket} into this ticket's branch conflicts in ${conflict.repo}: ${shown}${conflict.files.length > 10 ? ` and ${conflict.files.length - 10} more` : ''}. The merge was undone.`;
            this.stick(
                run,
                reasonOf(TicketReasonCode.enum.mergeConflict, {
                    nodeId: node.id,
                    nodeTitle: node.title,
                    message,
                    subTicket: conflict.subTicket,
                    repo: conflict.repo,
                    files: [...conflict.files],
                }),
                message,
            );
            return true;
        }
        this.mergeSubTickets(node, run);
        return true;
    }

    /** The merge job failed: the ticket is stuck, for a person to retry or stop. */
    private mergeFailed(node: WaitNode, run: NodeRunRecord, error: string): boolean {
        if (run.wait !== null) run.wait = { ...run.wait, pollOut: false };
        const message = `Could not merge the sub-tickets: ${error}`;
        this.stick(
            run,
            reasonOf(TicketReasonCode.enum.waitFailed, {
                nodeId: node.id,
                nodeTitle: node.title,
                message,
            }),
            message,
        );
        return true;
    }

    /**
     * A ticket stuck on a merge conflict goes on: its merge job runs again, without the
     * sub-ticket `skip` when a person chose to leave it out.
     */
    private mergeAgain(node: PipelineNode, skip: string | null): boolean {
        const run = this.currentRun();
        if (node.kind !== PipelineNodeKind.enum.wait || run === null || run.wait === null)
            return false;
        if (skip !== null && !run.wait.subTickets.some(({ key }) => key === skip)) return false;
        this.effects.push({ type: 'closeInbox' }, { type: 'cancelJobs' });
        this.state.reason = null;
        run.status = NodeRunStatus.enum.waiting;
        run.finishedAt = null;
        run.error = null;
        run.inboxItemId = null;
        run.wait = {
            ...run.wait,
            skipped: skip === null ? run.wait.skipped : [...new Set([...run.wait.skipped, skip])],
        };
        this.setStatus(TicketStatus.enum.waiting, TicketWaitingOn.enum.subTickets);
        this.mergeSubTickets(node, run);
        return true;
    }

    /**
     * A poll's answer: the runs it saw. Once every pushed repository has runs and all are
     * completed, the wait finishes Passed (each succeeded or was skipped) or Failed, with the
     * failed jobs and their log; otherwise it looks again a poll interval later.
     */
    private polled(node: WaitNode, run: NodeRunRecord, data: OutputData): boolean {
        const wait = run.wait;
        if (wait === null) return false;
        const parsed = CiPollResult.safeParse(data);
        if (!parsed.success)
            return this.pollFailed(
                run,
                'The worker answered the poll with data Landed cannot read.',
            );
        const { runs, failedJobs, log } = parsed.data;
        const completed = runs.every(({ status }) => status === 'completed');
        const everyRepo = wait.targets.every(({ repo }) => runs.some((one) => one.repo === repo));
        run.wait = {
            ...wait,
            runs,
            pollOut: false,
            failures: 0,
            lastError: null,
            wakeAt: Engine.earlier(this.later(node.pollSeconds), wait.deadlineAt),
        };
        if (runs.length === 0 || !completed || !everyRepo) return true;
        const passed = runs.every(({ conclusion }) => OK_CONCLUSIONS.has(conclusion ?? ''));
        const summary = runs.map(runSummaryOf);
        if (passed) {
            this.finishRun(run, WAIT_OUTPUT_PASSED, { runs: summary });
            this.follow(node, WAIT_OUTPUT_PASSED, false);
            return true;
        }
        this.finishRun(run, FAILED_OUTPUT_KEY, {
            runs: summary,
            failedJobs: failedJobs.map((job) => ({ ...job })),
            log,
        });
        this.follow(node, FAILED_OUTPUT_KEY, false);
        return true;
    }

    /**
     * A poll failed: the wait looks again a poll interval later; after
     * `MAX_WAIT_POLL_FAILURES` in a row the ticket is stuck, for a person to retry.
     */
    private pollFailed(run: NodeRunRecord, error: string): boolean {
        const wait = run.wait;
        const node = this.nodes.get(run.nodeId);
        if (wait === null || node?.kind !== PipelineNodeKind.enum.wait) return false;
        const failures = wait.failures + 1;
        run.wait = {
            ...wait,
            pollOut: false,
            failures,
            lastError: error,
            wakeAt: Engine.earlier(this.later(node.pollSeconds), wait.deadlineAt),
        };
        if (failures < MAX_WAIT_POLL_FAILURES) return true;
        const message = `Could not read CI ${failures} times in a row: ${error}`;
        this.stick(
            run,
            reasonOf(TicketReasonCode.enum.waitFailed, {
                nodeId: node.id,
                nodeTitle: node.title,
                message,
            }),
            message,
        );
        return true;
    }

    /**
     * A webhook call that named the ticket: the first output whose condition holds for the
     * payload, else Failed, with the payload and the fields read from it.
     */
    private hookReceived(payload: unknown): boolean {
        const waiting = this.waitingRun();
        if (waiting === null || waiting.node.mode !== 'webhook') return false;
        const { node, run } = waiting;
        const holds = (expression: string) => {
            try {
                return evaluateJsonCondition(payload, expression);
            } catch {
                return false;
            }
        };
        const output =
            node.branches.find(({ expression }) => holds(expression))?.key ?? FAILED_OUTPUT_KEY;
        const data: OutputData = { [WAIT_PAYLOAD_FIELD]: jsonOf(payload) };
        for (const field of node.fields) {
            let value: unknown;
            try {
                value = evaluateJsonPath(payload, field.path);
            } catch {
                value = undefined;
            }
            data[field.name] = jsonOf(value);
        }
        this.finishRun(run, output, data);
        this.follow(node, output, false);
        return true;
    }

    /** Keeps each repository's branch a Push & PR block pushed, with its pull request. */
    private notePushed(data: OutputData): void {
        const parsed = PushedBranch.array().safeParse(data['prs']);
        if (!parsed.success) return;
        const byRepo = new Map(this.state.pullRequests.map((one) => [one.repo, one]));
        for (const pushed of parsed.data) byRepo.set(pushed.repo, pushed);
        this.state.pullRequests = [...byRepo.values()];
    }

    /**
     * Arrives at a sub-pipeline: its run starts and its Input node hands on its inputs, read
     * from the blocks before it; then its blocks run, inline.
     */
    private enterSub(node: LibraryBlockNode, sub: PipelineGraph): void {
        const run = this.newRun(node, NodeRunStatus.enum.running);
        this.setStatus(TicketStatus.enum.running, null);
        const input = sub.nodes.find(({ kind }) => kind === PipelineNodeKind.enum.input);
        const inner =
            input === undefined
                ? undefined
                : this.nodes.get(`${node.id}${SUB_NODE_SEPARATOR}${input.id}`);
        if (inner === undefined) {
            this.failSub(node.id, 'The flow has no Input node.');
            return;
        }
        const inputs = Object.fromEntries(
            node.inputs.map(({ name, value }) => [name, this.resolve(value, node.id) ?? null]),
        );
        const inputRun = this.newRun(inner, NodeRunStatus.enum.running);
        this.finishRun(inputRun, INPUT_OUTPUT_KEY, inputs);
        run.data = null;
        this.follow(inner, INPUT_OUTPUT_KEY, false);
    }

    /**
     * Arrives at an Output node: the sub-pipeline's run finishes with that output, its fields
     * read from the sub-pipeline's blocks, and the ticket goes on from the sub-pipeline.
     */
    private leaveSub(node: OutputNode): void {
        const run = this.newRun(node, NodeRunStatus.enum.passed);
        run.output = node.output;
        run.finishedAt = this.context.now;
        const parentId = parentNodeIdOf(node.id);
        const parent = parentId === null ? undefined : this.nodes.get(parentId);
        const parentRun = parentId === null ? undefined : this.lastRunOf(parentId);
        if (parentId === null || parent === undefined || parentRun === undefined) return;
        const block =
            parent.kind === PipelineNodeKind.enum.block && parent.blockId !== null
                ? this.context.catalog.blocks.get(parent.blockId)
                : undefined;
        const output = block?.outputs.find(({ key }) => key === node.output);
        if (output === undefined) {
            this.failSub(parentId, `The flow has no output "${node.output}".`);
            return;
        }
        const data: OutputData = {};
        for (const field of output.fields) {
            const value = this.resolve(field.source ?? '', node.id);
            if (value !== undefined && value !== null && value !== '') data[field.name] = value;
        }
        const missing = output.fields.filter(({ name }) => data[name] === undefined);
        if (missing.length > 0) {
            this.failSub(
                parentId,
                `The flow finished with "${output.label}" without ${missing.map(({ name }) => name).join(', ')}.`,
            );
            return;
        }
        this.state.currentNodeId = parentId;
        this.finishRun(parentRun, output.key, data);
        this.follow(parent, output.key, false);
    }

    /** The sub-pipeline's run finishes with Failed, and the ticket goes on from there. */
    private failSub(parentId: string, error: string): void {
        const parent = this.nodes.get(parentId);
        const parentRun = this.lastRunOf(parentId);
        if (parent === undefined || parentRun === undefined) return;
        this.state.currentNodeId = parentId;
        this.finishRun(parentRun, FAILED_OUTPUT_KEY, { error });
        parentRun.error = error;
        this.follow(parent, FAILED_OUTPUT_KEY, false);
    }

    /** A block whose repositories come from data: the value its reference names now. */
    private reposValueOf(node: AgentNode | LibraryBlockNode): { reposValue?: ExpressionValue } {
        const repos = node.repos;
        if (repos === null || repos.source !== 'data') return {};
        const value = this.valueOfRef(repos.ref, node.id);
        return value === undefined ? {} : { reposValue: value };
    }

    /**
     * The comment of the person whose answer sent the ticket along `via`: the latest run of the
     * person block the wire leaves, when it finished with the wire's output and a comment.
     * Older runs have no `note`: none.
     */
    private feedbackVia(via: PipelineEdge | undefined): AgentFeedback | null {
        if (via === undefined) return null;
        const source = this.nodes.get(via.source);
        if (source?.kind !== PipelineNodeKind.enum.person) return null;
        const run = this.lastRunOf(source.id);
        if (run === undefined || run.output !== via.sourceOutput || run.data === null) return null;
        const note = run.data[PERSON_NOTE_FIELD];
        if (typeof note !== 'string' || note.trim() === '') return null;
        const by = run.data[PERSON_ANSWERED_BY_FIELD];
        return {
            by: typeof by === 'string' && by !== '' ? by : (run.decidedBy ?? 'A person'),
            block: run.title,
            output: source.outputs.find(({ key }) => key === run.output)?.label ?? run.output,
            note: note.trim(),
        };
    }

    /**
     * The failures a Run tests block reported when the ticket came along `via` from its
     * "failed" output: the report its run handed on, for the agent's prompt.
     */
    private testFailuresVia(via: PipelineEdge | undefined): AgentTestFailures | null {
        if (via === undefined || via.sourceOutput !== TESTS_FAILED_OUTPUT) return null;
        const source = this.nodes.get(via.source);
        if (source?.kind !== PipelineNodeKind.enum.agent || source.tests?.run == null) return null;
        const run = this.lastRunOf(source.id);
        if (run === undefined || run.output !== via.sourceOutput || run.data === null) return null;
        const report = run.data[TESTS_FAILURES_FIELD];
        if (typeof report !== 'string' || report.trim() === '') return null;
        return { block: run.title, report: report.slice(0, 40_000) };
    }

    /** The block's latest run on the ticket that was not left behind by a jump, if any. */
    private lastRunOf(nodeId: string): NodeRunRecord | undefined {
        return this.state.runs.filter((run) => run.nodeId === nodeId && !run.superseded).at(-1);
    }

    /** The notes of the block's last run on the ticket before `current`, if any. */
    private lastNotesOf(node: AgentNode, current: NodeRunRecord): string | null {
        const earlier = this.state.runs.filter(
            (run) => run.nodeId === node.id && run.id !== current.id && run.notes !== null,
        );
        return earlier[earlier.length - 1]?.notes ?? null;
    }

    /**
     * The value `@<title>.<field>` names: the field of the block's latest output that has it,
     * among the blocks of `scope` (a sub-pipeline's id, or null for the map's own blocks).
     */
    private valueOf(
        title: string,
        field: string,
        scope: string | null,
    ): ExpressionValue | undefined {
        const wanted = title.trim().toLowerCase();
        if (wanted === START_REF_TITLE.toLowerCase()) {
            if (field === 'title') return this.context.ticket.title;
            if (field === 'description') return this.context.ticket.description;
            if (field === 'type') return this.context.ticket.type ?? null;
            if (field === 'labels') return [...(this.context.ticket.labels ?? [])];
            if (field === 'repos') return [...(this.context.ticket.repos ?? [])];
            if (field === 'key') return this.context.ticket.key ?? '';
            if (field === CHANGED_REPOS_FIELD) {
                return this.state.repoChanges.filter(hasRepoChanges).map(({ key }) => key);
            }
        }
        for (let index = this.state.runs.length - 1; index >= 0; index -= 1) {
            const run = this.state.runs[index];
            if (run === undefined || run.superseded) continue;
            if (parentNodeIdOf(run.nodeId) !== scope) continue;
            if (run.title.trim().toLowerCase() !== wanted) continue;
            if (field === CHANGED_REPOS_FIELD && run.repoChanges !== null) {
                return run.repoChanges
                    .filter(({ changedByJob }) => changedByJob)
                    .map(({ key }) => key);
            }
            if (run.data === null) continue;
            const value = run.data[field];
            if (value !== undefined) return value as ExpressionValue;
        }
        return undefined;
    }

    /** The value a reference names, read for the block `nodeId`. */
    private valueOfRef(ref: string, nodeId: string): ExpressionValue | undefined {
        const [match] = refsIn(ref);
        return match === undefined
            ? undefined
            : this.valueOf(match.title, match.field, parentNodeIdOf(nodeId));
    }

    /**
     * A text with every reference replaced by its value (empty when it has none yet), read for
     * the block `nodeId`.
     */
    private fill(text: string, nodeId: string): string {
        const scope = parentNodeIdOf(nodeId);
        let filled = text;
        for (const { ref, title, field } of refsIn(text)) {
            filled = filled.split(ref).join(textOf(this.valueOf(title, field, scope)));
        }
        return filled;
    }

    /**
     * A value for the block `nodeId`: a text that is one reference keeps the value's type (a
     * list stays a list); any other text has its references filled in.
     */
    private resolve(text: string, nodeId: string): ExpressionValue | undefined {
        const trimmed = text.trim();
        const [only] = refsIn(trimmed);
        if (only !== undefined && only.ref === trimmed) return this.valueOfRef(trimmed, nodeId);
        return this.fill(text, nodeId);
    }
}

/** The conclusions a CI wait counts as passed. */
const OK_CONCLUSIONS: ReadonlySet<string> = new Set(['success', 'skipped', 'neutral']);

/** A CI run as a wait hands it on: `{ repo, name, url, conclusion }`. */
const runSummaryOf = ({ repo, name, url, conclusion }: CiRunLike) => ({
    repo,
    name,
    url,
    conclusion,
});

interface CiRunLike {
    readonly repo: string;
    readonly name: string;
    readonly url: string;
    readonly conclusion: string | null;
}

/** A value read from a webhook's payload, as JSON data (undefined becomes null). */
function jsonOf(value: unknown): OutputData[string] {
    if (value === undefined) return null;
    return JSON.parse(JSON.stringify(value)) as OutputData[string];
}

/** A wait's state before its first look. */
function emptyWaitOf(mode: WaitState['mode'], deadlineAt: string, wakeAt: string): WaitState {
    return {
        mode,
        deadlineAt,
        wakeAt,
        targets: [],
        runs: [],
        polls: 0,
        pollOut: false,
        failures: 0,
        lastError: null,
        workerOffline: false,
        hookToken: null,
        subTickets: [],
        skipped: [],
        merged: [],
    };
}

/** The sub-tickets as a Wait on them hands them on: `{ key, title, status, branch }`. */
function subTicketsData(
    subTickets: readonly WaitSubTicket[],
    skipped: readonly string[] = [],
): OutputData[string] {
    return subTickets.map(({ key, title, status, branch }) => ({
        key,
        title,
        status,
        branch,
        skipped: skipped.includes(key),
    }));
}
