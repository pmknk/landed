import { z } from 'zod';
import { CommandsMode, StoredAgent } from '../library/agent.schema';
import { Block, BlockKind } from '../library/block.schema';
import { Skill } from '../library/skill.schema';
import { Instruction } from '../library/instruction.schema';
import { McpServerItem } from '../library/mcp-server.schema';
import { WorkerMcpServerItem } from '../library/worker-mcp.schema';
import { MAX_PINNED_MEMORIES, MemoryId } from '../library/memory.schema';
import { PipelineGraph, PipelineNodeKind, RunNodeId, WaitMode } from '../pipeline/pipeline.schema';
import { ProjectId, TicketTypeName } from '../project/project.schema';
import { MAX_PROJECT_REPOSITORIES, RepositoryKey } from '../project/repository.schema';
import { WorkerId } from '../worker/worker.schema';

// Ticket contracts shared by the web app and the API. A ticket is one piece of work run through
// its project's pipeline: it enters at Start and moves block by block, each run of a block
// recorded on its timeline, until it reaches Done, stops at an output that is not wired, or is
// stopped by a person. A ticket keeps the pipeline and the library items it started with, so
// editing the pipeline or an agent never changes a ticket that is running.
// Schemas set no messages: every refusal is identified by its zod issue code, path and params.

export const TicketId = z.uuid();
export type TicketId = z.infer<typeof TicketId>;

/** The longest ticket title, counted after trimming. */
export const MAX_TICKET_TITLE_LENGTH = 200;
/** The longest ticket description, in characters. */
export const MAX_TICKET_DESCRIPTION_LENGTH = 20_000;

/**
 * Where a ticket is: a `draft` until a person starts it, `running` while a worker works on it,
 * `waiting` on a person (a question) or on a worker (a job not picked up yet), `stuck` until a
 * person decides (a loop used up, a condition that failed, a lost job, an answer that did not
 * match the outputs), `done` at a Done block and `stopped` by a person or at an output that is
 * not wired.
 */
export const TicketStatus = z.enum(['draft', 'running', 'waiting', 'stuck', 'done', 'stopped']);
export type TicketStatus = z.infer<typeof TicketStatus>;

/** Whether a ticket is over: nothing moves it any more. */
export const isTicketFinished = (status: TicketStatus): boolean =>
    status === TicketStatus.enum.done || status === TicketStatus.enum.stopped;

/**
 * What a waiting ticket waits on: a person, the worker, or a Wait block — CI, a webhook call, a
 * timer or its sub-tickets — with no process running.
 */
export const TicketWaitingOn = z.enum(['person', 'worker', 'ci', 'webhook', 'timer', 'subTickets']);
export type TicketWaitingOn = z.infer<typeof TicketWaitingOn>;

/**
 * Where one run of a block is: `queued` until a worker picks its job up, `running`, `waiting`
 * on a person, `passed` with one of its outputs, `failed` (a library block's Failed output),
 * `stuck` until a person decides, and `stopped` with the ticket.
 */
export const NodeRunStatus = z.enum([
    'queued',
    'running',
    'waiting',
    'passed',
    'failed',
    'stuck',
    'stopped',
]);
export type NodeRunStatus = z.infer<typeof NodeRunStatus>;

/** Why a ticket is stuck or stopped. */
export const TicketReasonCode = z.enum([
    /** A wire that goes back was followed more times than its max. */
    'loopLimit',
    /** A condition's expression could not be worked out. */
    'conditionError',
    /** The worker stopped reporting on a job. */
    'lostJob',
    /** An agent finished with an output the block does not have, or without its fields. */
    'invalidOutput',
    /** The worker could not run an agent. */
    'jobFailed',
    /** A block finished with an output no wire leaves from: the ticket stops there. */
    'unwiredOutput',
    /** A person stopped the ticket. */
    'stoppedByPerson',
    /** The pipeline has no block wired to its entry point: the ticket stops at once. */
    'noBlocks',
    /** A Wait block could not wait: nothing was pushed, or CI could not be read. */
    'waitFailed',
    /** The ticket spent its max spend: it waits before its next job for a person to decide. */
    'ticketBudget',
    /** A sub-ticket's branch could not be merged into the ticket's: its files conflict. */
    'mergeConflict',
]);
export type TicketReasonCode = z.infer<typeof TicketReasonCode>;

/** Why a ticket is stuck or stopped, with what the web app says it with. */
export const TicketReason = z.object({
    code: TicketReasonCode,
    nodeId: z.string().nullable(),
    nodeTitle: z.string().nullable(),
    /** The output it is about (`unwiredOutput`, `invalidOutput`, `loopLimit`). */
    output: z.string().nullable(),
    /** `loopLimit`: where the wire goes back to, how often it was followed and its max. */
    targetTitle: z.string().nullable(),
    count: z.number().int().nullable(),
    max: z.number().int().nullable(),
    /** `conditionError`, `jobFailed`, `invalidOutput`: what went wrong, in plain words. */
    message: z.string().nullable(),
    /** `stoppedByPerson`: who stopped it. */
    by: z.string().nullable(),
    /** `ticketBudget`: what the ticket spent, and its max spend, in US dollars. */
    spentUsd: z.number().min(0).nullable().default(null),
    budgetUsd: z.number().min(0).nullable().default(null),
    /** `mergeConflict`: the sub-ticket (`WEB-13`), its repository and the conflicting files. */
    subTicket: z.string().nullable().default(null),
    repo: z.string().nullable().default(null),
    files: z.array(z.string()).default([]),
});
export type TicketReason = z.infer<typeof TicketReason>;

/** The data a block hands on: its output's fields by name. */
export const OutputData = z.record(z.string(), z.json());
export type OutputData = z.infer<typeof OutputData>;

/** The longest text of a run event, in characters. */
export const MAX_RUN_EVENT_TEXT_LENGTH = 2000;
/** How many events one run of a block keeps; the oldest go first. */
export const MAX_RUN_EVENTS = 200;

const eventText = z.string().max(MAX_RUN_EVENT_TEXT_LENGTH);

/**
 * Something that happened inside an agent's run, as the worker reports it: a milestone it
 * reported (with its fields, and the rule's block and the output it gave back, if a rule
 * ran), a check that failed before the hand-off (and whether it goes back to the agent), or
 * a run that went on in the same session, or could not and started again with notes.
 */
export const RunEvent = z.discriminatedUnion('type', [
    z.object({
        /**
         * The skills a run had: each Landed skill, each Repo skill copied from a repository's
         * worktree (its branch), or not found there, and each skill a machine or repository
         * agent's file names (`skills:`): a machine skill from `~/.claude/skills` of the worker
         * (`worker`), a repository agent's from its repository's worktree.
         */
        type: z.literal('skills'),
        at: z.iso.datetime(),
        skills: z
            .array(
                z.object({
                    name: eventText,
                    /** Null for a Landed skill or a machine's. */
                    repositoryKey: z.string().max(100).nullable(),
                    /** The branch a Repo skill was read from. */
                    branch: z.string().max(200).nullable(),
                    /** A machine skill: the worker whose `~/.claude/skills` it came from. */
                    worker: z.string().max(100).nullable().default(null),
                    /** A Repo or machine skill that is not there. */
                    missing: z.boolean().default(false),
                }),
            )
            .max(100),
        /** Whether every skill of the step's repositories loads too (`useRepositorySkills`). */
        repositorySkills: z.boolean().default(false),
    }),
    z.object({
        /**
         * The instructions a run had: each Landed instruction (added to the agent's own), and
         * each Repo instruction checked in a repository's worktree (its branch), which Claude
         * Code loads there itself, or not found there.
         */
        type: z.literal('instructions'),
        at: z.iso.datetime(),
        instructions: z
            .array(
                z.object({
                    name: eventText,
                    /** Null for a Landed instruction. */
                    repositoryKey: z.string().max(100).nullable(),
                    /** The branch a Repo instruction was read from. */
                    branch: z.string().max(200).nullable(),
                    /** A Repo instruction its repository's branch does not have. */
                    missing: z.boolean().default(false),
                }),
            )
            .max(100),
    }),
    z.object({
        /**
         * The library MCP servers a run had: each server, its tool filter and the tools it let
         * through (by name, when the server's tools were known), or how many.
         */
        type: z.literal('mcpServers'),
        at: z.iso.datetime(),
        servers: z
            .array(
                z.object({
                    name: z.string().max(40),
                    mode: z.enum(['all', 'only', 'exclude']),
                    /** How many tools it let through; null when the server's tools were not known. */
                    toolCount: z.number().int().min(0).nullable(),
                    /** The filter's tools: the allowed ones (`only`) or the excluded ones. */
                    tools: z.array(z.string().max(200)).max(300),
                    /** A server from the worker's own Claude Code config. */
                    worker: z.boolean().default(false),
                }),
            )
            .max(20),
    }),
    z.object({
        type: z.literal('milestone'),
        at: z.iso.datetime(),
        key: z.string().max(40),
        label: eventText,
        data: z.record(z.string(), eventText),
        /** The rule that ran: its block, the output it gave back and how many times it ran. */
        rule: z
            .object({
                blockName: eventText,
                output: z.string().max(40),
                outputLabel: eventText,
                runs: z.number().int().min(1),
            })
            .nullable(),
    }),
    z.object({
        type: z.literal('checkFailed'),
        at: z.iso.datetime(),
        message: eventText,
        /** 1 for the first answer that failed, then 2… */
        tryNumber: z.number().int().min(1),
        /** Whether the failure went back to the agent to fix; false when its tries are used up. */
        retried: z.boolean(),
    }),
    z.object({ type: z.literal('resumed'), at: z.iso.datetime() }),
    z.object({ type: z.literal('resumeFallback'), at: z.iso.datetime(), message: eventText }),
    z.object({
        /**
         * The agent changed its ticket (`update_ticket`): by whom (the agent, the block) and
         * each change in words ("labels +bug, +web", "priority → high", "section “Triage”").
         */
        type: z.literal('ticketUpdated'),
        at: z.iso.datetime(),
        agentName: eventText,
        blockTitle: eventText,
        changes: z.array(eventText).max(20),
    }),
]);
export type RunEvent = z.infer<typeof RunEvent>;

/**
 * One repository's changes on the ticket's branch, as the worker reports them after an agent or
 * a script job: what differs from the main branch (committed or not, new files too) and the
 * commits on the branch, and whether this job changed anything in it.
 */
export const RepoChange = z.object({
    /** The repository's key in the project. */
    key: z.string().max(40),
    /** `landed/WEB-12`. */
    branch: z.string().max(300),
    /** The repository's worktree on the worker, an absolute path. */
    path: z.string().max(2000),
    files: z.number().int().min(0),
    insertions: z.number().int().min(0),
    deletions: z.number().int().min(0),
    /** Commits on the branch that the main branch does not have. */
    commits: z.number().int().min(0),
    /** Whether the job that reported it changed the repository (files or commits). */
    changedByJob: z.boolean(),
});
export type RepoChange = z.infer<typeof RepoChange>;

/** Whether a repository's branch differs from its main branch. */
export const hasRepoChanges = (change: RepoChange): boolean =>
    change.files > 0 || change.commits > 0;

/** A repository on GitHub: `owner/name`, as its remote's URL names it. */
export const GitHubRepoName = z.object({
    owner: z.string().min(1).max(100),
    name: z.string().min(1).max(100),
});
export type GitHubRepoName = z.infer<typeof GitHubRepoName>;

/**
 * A repository's branch a Push & PR block pushed, and its pull request (null when it opened
 * none): what a CI wait waits on, and what the ticket's Repositories panel links to.
 */
export const PushedBranch = z.object({
    /** The repository's key in the project. */
    repo: z.string().max(40),
    /** `landed/WEB-12`. */
    branch: z.string().max(300),
    /** The commit it pushed. */
    headSha: z.string().regex(/^[0-9a-f]{7,64}$/),
    /** The remote it pushed to (`origin`). */
    remote: z.string().max(100).default('origin'),
    url: z.string().max(2000).nullable(),
    number: z.number().int().positive().nullable(),
    /** The GitHub repository the remote points to: a CI wait polls it from any worker. */
    github: GitHubRepoName.nullable().default(null),
});
export type PushedBranch = z.infer<typeof PushedBranch>;

/** One GitHub Actions run on a pushed commit, as a CI wait saw it. */
export const CiRun = z.object({
    repo: z.string().max(40),
    name: z.string().max(300),
    url: z.string().max(2000),
    /** `queued`, `in_progress`, `completed`… */
    status: z.string().max(40),
    /** Once completed: `success`, `failure`, `cancelled`, `skipped`… */
    conclusion: z.string().max(40).nullable(),
});
export type CiRun = z.infer<typeof CiRun>;

/** A job of a failed run: what a fixing agent reads. */
export const CiFailedJob = z.object({
    repo: z.string().max(40),
    workflow: z.string().max(300),
    job: z.string().max(300),
    url: z.string().max(2000),
});
export type CiFailedJob = z.infer<typeof CiFailedJob>;

/** A commit a CI wait waits on: a repository's pushed branch. */
export const WaitTarget = z.object({
    repo: z.string().max(40),
    branch: z.string().max(300),
    sha: z.string().max(64),
    remote: z.string().max(100),
    /** The GitHub repository the remote points to, recorded when it was pushed. */
    github: GitHubRepoName.nullable().default(null),
});
export type WaitTarget = z.infer<typeof WaitTarget>;

/**
 * A sub-ticket as a Wait on sub-tickets sees it: which block of the parent made it, its status,
 * its branch and the repositories it worked in (what is merged).
 */
export const WaitSubTicket = z.object({
    number: z.number().int().positive(),
    key: z.string().max(60),
    title: z.string().max(MAX_TICKET_TITLE_LENGTH),
    status: TicketStatus,
    /** The parent's block that made it; null for one a person added. */
    createdByNodeId: z.string().nullable().default(null),
    branch: z.string().max(300),
    repos: z.array(z.string()).default([]),
});
export type WaitSubTicket = z.infer<typeof WaitSubTicket>;

/**
 * A Wait block's run while it waits, as the engine keeps it: when it times out, when Landed
 * looks at it next (`wakeAt`: a poll, or the time out), and for CI the commits it waits on, the
 * runs the last poll saw, whether a poll job is out, how many polls failed in a row and whether
 * the worker was offline at the last look (polls are paused then).
 */
export const WaitState = z.object({
    mode: WaitMode,
    deadlineAt: z.iso.datetime(),
    wakeAt: z.iso.datetime(),
    targets: z.array(WaitTarget).default([]),
    runs: z.array(CiRun).default([]),
    polls: z.number().int().min(0).default(0),
    pollOut: z.boolean().default(false),
    failures: z.number().int().min(0).default(0),
    lastError: z.string().max(2000).nullable().default(null),
    workerOffline: z.boolean().default(false),
    /** Webhook: its URL's token, by which a call finds the ticket. */
    hookToken: z.string().nullable().default(null),
    /** Sub-tickets: those it waits for, as the last look saw them, oldest first. */
    subTickets: z.array(WaitSubTicket).default([]),
    /** Sub-tickets: those a person chose not to merge, by key. */
    skipped: z.array(z.string()).default([]),
    /** Sub-tickets: those merged into the ticket's branch, by key. */
    merged: z.array(z.string()).default([]),
});
export type WaitState = z.infer<typeof WaitState>;

/**
 * Where an agent step's agent came from: `live` the library's agent as it was when the job was
 * made; `pinned` the copy the run started with, because the ticket pins agent versions;
 * `removed` that copy, because the agent was deleted from the library meanwhile; `copy` that
 * copy, because the library could not be read for the ticket.
 */
export const AgentSource = z.enum(['live', 'pinned', 'removed', 'copy', 'draft']);
export type AgentSource = z.infer<typeof AgentSource>;

/**
 * What a person did to make a block run again: `restart` runs the block the ticket is at again
 * ("Restart step"), `runFrom` moves the ticket back to an earlier block of the run and runs it
 * from there ("Run from this step").
 */
export const RerunKind = z.enum(['restart', 'runFrom']);
export type RerunKind = z.infer<typeof RerunKind>;

/** The longest note a person gives the agent when they restart a step. */
export const MAX_RERUN_NOTE_LENGTH = 4_000;

/**
 * How a run that a person started again began: who, whether the agent went on in its session
 * (`fresh` false) or started a new one, and their note for the agent (null for none).
 */
export const RunRerun = z.object({
    kind: RerunKind,
    by: z.string(),
    fresh: z.boolean(),
    note: z.string().max(MAX_RERUN_NOTE_LENGTH).nullable(),
    at: z.iso.datetime(),
});
export type RunRerun = z.infer<typeof RunRerun>;

/** One run of one block on a ticket, as the engine keeps it. */
export const NodeRunRecord = z.object({
    id: z.uuid(),
    /** The block's id; a block of a sub-pipeline on the map is `<sub-pipeline>/<block>`. */
    nodeId: RunNodeId,
    kind: PipelineNodeKind,
    /** The block's title (`Done` for a Done block). */
    title: z.string(),
    /** 1 for the block's first run on the ticket, then 2, 3… */
    attempt: z.number().int().positive(),
    status: NodeRunStatus,
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime().nullable(),
    /** The output it finished with; null while it runs. */
    output: z.string().nullable(),
    data: OutputData.nullable(),
    /** What went wrong, in plain words. */
    error: z.string().nullable(),
    /** Agents: what the run cost, in US dollars, and how many turns it took. */
    costUsd: z.number().min(0).nullable(),
    turns: z.number().int().min(0).nullable(),
    /** Agents: the `claude` session, so a later job can resume it. */
    sessionId: z.string().nullable(),
    /** Agents: the notes it left for its next run on the ticket. */
    notes: z.string().nullable(),
    /** The worker job that runs it (agents and library blocks). */
    jobId: z.uuid().nullable(),
    /** The Inbox item it waits on (a person's question, a stuck ticket). */
    inboxItemId: z.uuid().nullable(),
    /** Who answered it or picked its output, by name. */
    decidedBy: z.string().nullable(),
    /** Agents: what happened inside the run (milestones, checks, the session), in order. */
    events: z.array(RunEvent).default([]),
    /** Agents and scripts: each repository's changes after the job; null before it reported. */
    repoChanges: z.array(RepoChange).nullable().default(null),
    /** Wait blocks: what it waits on, while it waits and as it ended. */
    wait: WaitState.nullable().default(null),
    /**
     * Agent blocks: the agent the job was built with (a Landed agent's id), its version and
     * which commands it might run, and where it came from (`AgentSource`); null on other
     * blocks, for repository agents and for runs from before Landed kept them.
     */
    agentId: z.uuid().nullable().default(null),
    agentVersion: z.number().int().positive().nullable().default(null),
    agentCommandsMode: CommandsMode.nullable().default(null),
    agentSource: AgentSource.nullable().default(null),
    /** A run a person started again ("Restart step", "Run from this step"); null otherwise. */
    rerun: RunRerun.nullable().default(null),
    /** A run a person's restart or run-from stopped: who, and which of the two. */
    stoppedBy: z.object({ by: z.string(), kind: RerunKind }).nullable().default(null),
    /**
     * A run left behind when a person ran the ticket again from an earlier block: it stays in
     * the history, but its outputs no longer feed later blocks.
     */
    superseded: z.boolean().default(false),
});
export type NodeRunRecord = z.infer<typeof NodeRunRecord>;

/** Where a ticket is in its pipeline: the engine's whole state, stored on the ticket. */
export const TicketRunState = z.object({
    status: TicketStatus,
    waitingOn: TicketWaitingOn.nullable(),
    reason: TicketReason.nullable(),
    /** The block the ticket is at; null before it starts. */
    currentNodeId: z.string().nullable(),
    /** How many times each wire that goes back was followed, by the wire's id. */
    loops: z.record(z.string(), z.number().int().min(0)),
    /** Every run of a block, in the order they started. */
    runs: z.array(NodeRunRecord),
    /** Each repository's changes on the ticket's branch, as the last job that reported saw them. */
    repoChanges: z.array(RepoChange).default([]),
    /** Each repository's branch a Push & PR block pushed last, with its pull request. */
    pullRequests: z.array(PushedBranch).default([]),
});
export type TicketRunState = z.infer<typeof TicketRunState>;

/**
 * The library items a ticket runs with, copied when it starts: the agents and the library
 * blocks its pipeline uses, the agents' skills and the blocks they may call as tools. Blocks
 * name the worker secrets they read; their values never reach Landed.
 */
export const TicketLibrary = z.object({
    agents: z.array(StoredAgent),
    skills: z.array(Skill),
    blocks: z.array(Block),
    /** Its agents' Landed instructions; tickets started before instructions had none. */
    instructions: z.array(Instruction).default([]),
    /** Its agents' MCP servers; tickets started before servers had none. */
    mcpServers: z.array(McpServerItem).default([]),
    /** Its agents' servers from workers (names and tools only); none before them. */
    workerMcpServers: z.array(WorkerMcpServerItem).default([]),
    /**
     * The workspace's repositories' keys by id, as the ticket started: a Repo skill names its
     * repository by id, a job's repositories go by key.
     */
    repoKeys: z.record(z.string(), z.string()).default({}),
    /** A Conductor plan's draft agents (in `agents`, never in the workspace's library), by id. */
    draftAgentIds: z.array(z.string()).optional(),
});
export type TicketLibrary = z.infer<typeof TicketLibrary>;

export const TicketTitle = z.string().trim().min(1).max(MAX_TICKET_TITLE_LENGTH);

/** The longest label, and how many a ticket may have. */
export const MAX_TICKET_LABEL_LENGTH = 30;
export const MAX_TICKET_LABELS = 20;

/** A free-form tag on a ticket ("urgent"): one line, no comma. */
export const TicketLabel = z
    .string()
    .trim()
    .min(1)
    .max(MAX_TICKET_LABEL_LENGTH)
    .regex(/^[^,\r\n]+$/);
export type TicketLabel = z.infer<typeof TicketLabel>;

/** A ticket's labels: each once, without regard to case. */
export const TicketLabels = z
    .array(TicketLabel)
    .max(MAX_TICKET_LABELS)
    .transform((labels) =>
        labels.filter(
            (label, index) =>
                labels.findIndex((one) => one.toLowerCase() === label.toLowerCase()) === index,
        ),
    );

/** How urgent a ticket is; tickets without one have null. */
export const TicketPriority = z.enum(['low', 'medium', 'high', 'urgent']);
export type TicketPriority = z.infer<typeof TicketPriority>;

/** The longest title of an agent note section, and its longest body (Markdown). */
export const MAX_AGENT_NOTE_TITLE_LENGTH = 100;
export const MAX_AGENT_NOTE_BODY_LENGTH = 20_000;
/** How many sections a ticket's agent notes hold at most. */
export const MAX_AGENT_NOTE_SECTIONS = 20;

/**
 * One section of a ticket's "Agent notes" (`update_ticket`): what an agent wrote for people
 * (a triage, a summary, a report), kept apart from the person's description. Sections are keyed
 * by title, without regard to case: writing one again replaces it. Each keeps who wrote it last
 * (the agent and its version, the block and the run of it) and when.
 */
export const AgentNoteSection = z.object({
    title: z.string().trim().min(1).max(MAX_AGENT_NOTE_TITLE_LENGTH),
    body: z.string().max(MAX_AGENT_NOTE_BODY_LENGTH),
    agentName: z.string(),
    agentVersion: z.number().int().positive().nullable(),
    nodeId: z.string(),
    blockTitle: z.string(),
    /** The run of the block that wrote it; null for a person's section (Ask AI). */
    runId: z.uuid().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
});
export type AgentNoteSection = z.infer<typeof AgentNoteSection>;

/**
 * What a ticket is: one run through its project's `pipeline`, or a `task` — one agent given an
 * ad-hoc task from the Inbox, outside the pipeline.
 */
export const TicketKind = z.enum(['pipeline', 'task']);
export type TicketKind = z.infer<typeof TicketKind>;

/** The longest task, in characters. */
export const MAX_TASK_LENGTH = 20_000;

/**
 * `POST /api/workspaces/:workspaceId/tasks`: gives an agent of the library an ad-hoc task in a
 * project: a ticket of kind `task` with one agent block, which asks in the Inbox when it needs a
 * person. With `askBeforeFinish`, its final answer goes to the Inbox first: Accept finishes the
 * task, Send back returns it with a comment and resumes the same session.
 */
export const CreateTaskInput = z.object({
    projectId: ProjectId,
    agentId: z.uuid(),
    task: z.string().trim().min(1).max(MAX_TASK_LENGTH),
    askBeforeFinish: z.boolean(),
});
export type CreateTaskInput = z.infer<typeof CreateTaskInput>;

/** A task's agent block, its output and the approval block "Ask me before it finishes" adds. */
export const TASK_AGENT_NODE_ID = 'task';
export const TASK_AGENT_TITLE = 'Task';
export const TASK_RESULT_FIELD = 'result';
export const TASK_REVIEW_NODE_ID = 'review';
export const TASK_REVIEW_TITLE = 'Your review';
export const TASK_ACCEPT_KEY = 'accept';
export const TASK_SEND_BACK_KEY = 'send_back';
export const TASK_COMMENT_FIELD = 'comment';

/** A ticket's chosen repositories: workspace repository keys, each once, the first primary. */
export const TicketRepoKeys = z
    .array(RepositoryKey)
    .max(MAX_PROJECT_REPOSITORIES)
    .refine((keys) => new Set(keys).size === keys.length, { params: { reason: 'duplicate' } });

/** What a person writes on a ticket: its title, description, type, labels and repositories. */
const ticketFields = {
    title: TicketTitle,
    description: z.string().trim().max(MAX_TICKET_DESCRIPTION_LENGTH),
    /** One of the project's ticket types, or none. */
    type: TicketTypeName.nullable().default(null),
    labels: TicketLabels.default([]),
    /**
     * The repositories it works in (`@Ticket.repos`), by key; null for the project's default
     * repositories. A key the workspace does not have is refused with `UnknownRepository`.
     */
    repos: TicketRepoKeys.nullable().default(null),
};

/**
 * `POST /api/workspaces/:workspaceId/projects/:projectId/tickets`: creates it and starts it at
 * once, or keeps it as a draft (`start: false`) until a person starts it. A type the project
 * does not have is refused with `422` `UnknownTicketType`.
 */
export const CreateTicketInput = z.object({
    ...ticketFields,
    start: z.boolean().default(true),
    /**
     * The project's pipeline it runs; null to let the project's pick rules choose (else its
     * default). A pipeline the project does not have is refused with `422` `UnknownPipeline`.
     */
    pipelineId: z.uuid().nullable().default(null),
    /**
     * Makes it a sub-ticket of the project's ticket with this number (one that is not a
     * sub-ticket itself); `422` `UnknownParentTicket` otherwise.
     */
    parentNumber: z.number().int().positive().nullable().default(null),
    /**
     * The memories pinned on it (its agents get them in full), saved before it starts so its
     * first job has them; ids the workspace does not have are left out. Later pins go through
     * `PUT …/memories/tickets/:ticketId/pins`.
     */
    memoryIds: z.array(MemoryId).max(MAX_PINNED_MEMORIES).default([]),
    /**
     * The person's chat it is made from ("Turn into ticket" with "Attach this chat"): kept on
     * the ticket, whose page links to it, and the chat shows "Ticket <KEY>". A chat that is
     * not the person's is refused with `404` `ChatConversationNotFound`.
     */
    chatId: z.uuid().nullable().default(null),
    /**
     * "Pin agent versions": each step runs its agent as the run started with it (the copy
     * taken at the start) instead of the library's agent as it is when the step begins.
     * A sub-ticket takes its parent's setting.
     */
    pinAgents: z.boolean().default(false),
});
export type CreateTicketInput = z.infer<typeof CreateTicketInput>;

/**
 * `PUT …/tickets/:number`: a draft's title, description, type and labels; `409`
 * `TicketNotDraft` once it started.
 */
export const UpdateTicketInput = z.object(ticketFields);
export type UpdateTicketInput = z.infer<typeof UpdateTicketInput>;

/** `PUT …/tickets/:number/pin-agents`: turns "Pin agent versions" on or off. */
export const SetPinAgentsInput = z.object({ pinAgents: z.boolean() });
export type SetPinAgentsInput = z.infer<typeof SetPinAgentsInput>;

/**
 * `POST …/tickets/:number/run`: runs one of the project's pipelines on a draft, or on a ticket
 * that is done or stopped, from its Start, on the same branch and worktrees; the run before is
 * kept as an earlier run. `409` `TicketNotFinished` while it runs, `422` `UnknownPipeline` for a
 * pipeline the project does not have.
 */
export const RunTicketPipelineInput = z.object({ pipelineId: z.uuid() });
export type RunTicketPipelineInput = z.infer<typeof RunTicketPipelineInput>;

/** The id people see: the project's key and the ticket's number, `WEB-12`. */
export const ticketKeyOf = (projectKey: string, number: number): string =>
    `${projectKey}-${number}`;

/** The Git branch a ticket's work happens on: `landed/WEB-12`. */
export const ticketBranchOf = (projectKey: string, number: number): string =>
    `landed/${ticketKeyOf(projectKey, number)}`;

/** One ticket in a list. */
export const TicketSummary = z.object({
    id: TicketId,
    projectId: ProjectId,
    /** Starts at 1 in each project. */
    number: z.number().int().positive(),
    /** `WEB-12`. */
    key: z.string(),
    title: z.string(),
    /** A pipeline ticket, or an ad-hoc task from the Inbox. */
    kind: TicketKind.default('pipeline'),
    /** Tasks: the agent's name. */
    agentName: z.string().nullable().default(null),
    /** One of its project's ticket types, or none. */
    type: z.string().nullable().default(null),
    labels: z.array(z.string()).default([]),
    /** How urgent it is (set by an agent's `update_ticket`); null for none. */
    priority: TicketPriority.nullable().default(null),
    /** The project's pipeline it runs and its name then; null for tasks. */
    pipelineId: z.uuid().nullable().default(null),
    pipelineName: z.string().nullable().default(null),
    /** A sub-ticket: its parent's number and key; null otherwise. */
    parentNumber: z.number().int().positive().nullable().default(null),
    parentKey: z.string().nullable().default(null),
    /**
     * A sub-ticket an agent made (`create_sub_tickets`): the parent's block and its title, and
     * the run of it; null for one a person added and for other tickets.
     */
    createdByNodeId: z.string().nullable().default(null),
    createdByNodeTitle: z.string().nullable().default(null),
    createdByRunId: z.uuid().nullable().default(null),
    /** How many sub-tickets it has, and how many of them are done. */
    subTicketCount: z.number().int().min(0).default(0),
    subTicketsDone: z.number().int().min(0).default(0),
    /** 1 for its first run through the pipeline; "Start again" makes 2, 3… */
    runNumber: z.number().int().positive().default(1),
    status: TicketStatus,
    waitingOn: TicketWaitingOn.nullable(),
    /** The title of the block it is at; null before it starts. */
    currentNodeTitle: z.string().nullable(),
    createdByName: z.string(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime().nullable(),
});
export type TicketSummary = z.infer<typeof TicketSummary>;

/** `GET /api/workspaces/:workspaceId/projects/:projectId/tickets`, newest first. */
export const TicketList = z.object({ tickets: z.array(TicketSummary) });
export type TicketList = z.infer<typeof TicketList>;

/**
 * `?status=`, `?priority=`, `?type=` and `?label=` of the ticket list: the tickets with that
 * status, priority, of that type and with that label; every ticket when absent.
 */
export const TicketListQuery = z.object({
    status: TicketStatus.optional(),
    priority: TicketPriority.optional(),
    type: TicketTypeName.optional(),
    label: TicketLabel.optional(),
});
export type TicketListQuery = z.infer<typeof TicketListQuery>;

/** One output of a block on the ticket's map, with its fields. */
export const TicketNodeOutput = z.object({
    key: z.string(),
    label: z.string(),
    fields: z.array(z.string()),
    tone: z.enum(['output', 'passed', 'failed']),
});
export type TicketNodeOutput = z.infer<typeof TicketNodeOutput>;

/** One block of the ticket's pipeline, as the ticket page draws it. */
export const TicketNode = z.object({
    /** A block of a flow is `<flow>/<block>`. */
    id: RunNodeId,
    kind: PipelineNodeKind,
    title: z.string(),
    /** Library blocks: `http`, `script`, `mcp` or `subpipeline`. */
    blockKind: BlockKind.nullable(),
    /** Wait blocks: what they wait for. */
    waitMode: WaitMode.nullable().default(null),
    /** Sub-pipelines: how many blocks their map has, Input and Output nodes left out. */
    blockCount: z.number().int().min(0).nullable().default(null),
    outputs: z.array(TicketNodeOutput),
    /**
     * Agent blocks: the agent and its version as the run started with them (each run of the
     * block keeps the version it ran with: `NodeRunRecord.agentVersion`).
     */
    agentName: z.string().nullable().default(null),
    agentVersion: z.number().int().positive().nullable().default(null),
    /** Agent blocks: which commands that agent may run (`all`: every command); null otherwise. */
    agentCommandsMode: CommandsMode.nullable().default(null),
});
export type TicketNode = z.infer<typeof TicketNode>;

/** One run of a block, as the ticket page shows it: the record with its job's live state. */
export const NodeRunView = NodeRunRecord.extend({
    /** The job's last status line ("Running npm test"). */
    statusLine: z.string().nullable(),
    /** The last lines of the job's log. */
    logTail: z.array(z.string()),
});
export type NodeRunView = z.infer<typeof NodeRunView>;

/** One wire that goes back: how often it was followed and its max. */
export const TicketLoop = z.object({
    edgeId: z.string(),
    sourceTitle: z.string(),
    targetTitle: z.string(),
    count: z.number().int().min(0),
    max: z.number().int().min(0),
});
export type TicketLoop = z.infer<typeof TicketLoop>;

/** A flow on the ticket's map, as the ticket started with it: its map, to draw it opened. */
export const TicketFlow = z.object({
    blockId: z.uuid(),
    name: z.string(),
    version: z.number().int().positive(),
    graph: PipelineGraph,
    /** Its outputs' labels, by key, for its Output nodes. */
    outputs: z.array(z.object({ key: z.string(), label: z.string() })),
});
export type TicketFlow = z.infer<typeof TicketFlow>;

/**
 * An earlier run of the ticket, kept when it was started again or another pipeline was run on
 * it: each run is of one pipeline, on the same branch and worktrees.
 */
export const TicketEarlierRun = z.object({
    /** 1 for its first run, then 2… */
    number: z.number().int().positive(),
    pipelineVersion: z.number().int().min(0),
    status: TicketStatus,
    reason: TicketReason.nullable(),
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime().nullable(),
    runs: z.array(NodeRunRecord),
    /** The project's pipeline it ran and its name then; null for runs from before. */
    pipelineId: z.uuid().nullable().default(null),
    pipelineName: z.string().nullable().default(null),
    /** Who started it; null for runs from before. */
    startedBy: z.string().nullable().default(null),
    /** The branches it pushed, with their pull requests. */
    pullRequests: z.array(PushedBranch).default([]),
});
export type TicketEarlierRun = z.infer<typeof TicketEarlierRun>;

/**
 * A workspace repository as a ticket knows it: copied when it starts, so a block names the
 * repositories by the keys they had then. Its folders are read from the workspace's
 * repositories when a worker claims a job.
 */
export const TicketRepository = z.object({
    key: z.string(),
    name: z.string().default(''),
    mainBranch: z.string(),
    remoteUrl: z.string().nullable().default(null),
});
export type TicketRepository = z.infer<typeof TicketRepository>;

/**
 * Why a ticket's job is not picked up: no online worker has what it needs. `workerName` is the
 * worker it is pinned to (when that one is offline), `repos` the repositories it needs a folder
 * of and `secrets` the worker secrets it reads.
 */
export const WorkerWait = z.object({
    workerId: z.uuid().nullable(),
    workerName: z.string().nullable(),
    repos: z.array(z.string()),
    secrets: z.array(z.string()),
});
export type WorkerWait = z.infer<typeof WorkerWait>;

/** A sub-ticket as its parent's page lists it: with its chosen repositories. */
export const SubTicket = TicketSummary.extend({ repos: z.array(z.string()).default([]) });
export type SubTicket = z.infer<typeof SubTicket>;

/** `GET /api/workspaces/:workspaceId/projects/:projectId/tickets/:number`. */
export const TicketDetail = TicketSummary.extend({
    description: z.string(),
    /** `landed/WEB-12`. */
    branch: z.string(),
    /** The worker it is pinned to: the one of its first job that needed a repository. */
    workerId: WorkerId.nullable(),
    /** Its chosen repositories (`@Ticket.repos`), by key; the first is primary. */
    repos: z.array(z.string()).default([]),
    /** The repositories it chose or worked in, as it knows them. */
    repositories: z.array(TicketRepository).default([]),
    /** While its job waits for a worker that has what it needs: what that is. */
    workerWait: WorkerWait.nullable().default(null),
    /** Each repository's changes on its branch, as the last job that reported saw them. */
    repoChanges: z.array(RepoChange).default([]),
    /** Each repository's branch a Push & PR block pushed, with its pull request. */
    pullRequests: z.array(PushedBranch).default([]),
    pipelineVersion: z.number().int().min(0),
    /** The ticket's pipeline, as it started, block by block in the map's order. */
    nodes: z.array(TicketNode),
    graph: PipelineGraph,
    /** The flows on its map, and the flows inside them, as it started with them. */
    flows: z.array(TicketFlow).default([]),
    currentNodeId: z.string().nullable(),
    reason: TicketReason.nullable(),
    runs: z.array(NodeRunView),
    loops: z.array(TicketLoop),
    /** What its agents cost so far, in US dollars. */
    costUsd: z.number().min(0),
    /** Its max spend, in US dollars, checked between jobs; null when it has none. */
    budgetUsd: z.number().min(0).nullable().default(null),
    /** Its Inbox items that wait on a person, oldest first. */
    openInboxItemIds: z.array(z.uuid()),
    /** Its earlier runs through the pipeline, oldest first, when it was started again. */
    earlierRuns: z.array(TicketEarlierRun).default([]),
    /** When its current run started and who started it; null for a draft. */
    runStartedAt: z.iso.datetime().nullable().default(null),
    runStartedBy: z.string().nullable().default(null),
    /** A sub-ticket: its parent's title. */
    parentTitle: z.string().nullable().default(null),
    /** Its sub-tickets, oldest first. */
    subTickets: z.array(SubTicket).default([]),
    /** The chat it was made from, while that chat exists (only its person can open it). */
    chat: z.object({ id: z.uuid(), title: z.string() }).nullable().default(null),
    /**
     * "Pin agent versions": its steps run the agents as its run started with them; off, each
     * step takes the library's agent as it is when the step begins.
     */
    pinAgents: z.boolean().default(false),
    /** What its agents wrote for people (`update_ticket` sections), oldest first. */
    agentNotes: z.array(AgentNoteSection).default([]),
});
export type TicketDetail = z.infer<typeof TicketDetail>;

/**
 * The codes the ticket endpoints answer with besides the shared ones and `ProjectNotFound`:
 * `TicketNotFound` (404); `PipelineNotReady` (422) when the project's pipeline is not saved or
 * has problems; `ProjectNeedsWorker` (422) when the project has no worker; `TicketNotStuck`
 * (409) for a retry of a ticket that is not stuck; `TicketFinished` (409) for an action on a
 * ticket that is done or stopped; `TicketNotDraft`, `TicketNotFinished` and
 * `UnknownTicketType` as their codes say.
 */
export const TicketErrorCode = z.enum([
    'TicketNotFound',
    'PipelineNotReady',
    'ProjectNeedsWorker',
    'TicketNotStuck',
    'TicketFinished',
    /** An edit, a delete or a start of a ticket that is not a draft (409). */
    'TicketNotDraft',
    /** "Start again" or "Run pipeline" of a ticket that is running (409). */
    'TicketNotFinished',
    /** A type the project does not have (422). */
    'UnknownTicketType',
    /** A repository the workspace does not have (422). */
    'UnknownRepository',
    /** A pipeline the project does not have (422). */
    'UnknownPipeline',
    /** A parent the project does not have, or one that is a sub-ticket itself (422). */
    'UnknownParentTicket',
    /** "Restart step" or "Run from this step" of a block that cannot run again now (409). */
    'StepCannotRun',
]);
export type TicketErrorCode = z.infer<typeof TicketErrorCode>;

/** How a restarted step's agent goes on: in its session (keeps its context), or a new one. */
export const RerunMode = z.enum(['resume', 'fresh']);
export type RerunMode = z.infer<typeof RerunMode>;

/**
 * `POST …/tickets/:number/restart-step`: runs the block the ticket is at again — its job (if
 * any) is cancelled, its open Inbox items are closed, the run is marked stopped and a new try
 * of the block starts with the same inputs. `mode` says whether an agent resumes its session;
 * `note` goes into its prompt or next message.
 */
export const RestartStepInput = z.object({
    mode: RerunMode.default('fresh'),
    note: z.string().trim().max(MAX_RERUN_NOTE_LENGTH).default(''),
});
export type RestartStepInput = z.input<typeof RestartStepInput>;

/**
 * `POST …/tickets/:number/run-from`: stops what runs now and moves the ticket back to an
 * earlier block of the run (`nodeId`), which runs again with the inputs the blocks before it
 * give now. The later runs stay in the history as superseded; the branch is not reset.
 */
export const RunFromStepInput = RestartStepInput.extend({ nodeId: RunNodeId });
export type RunFromStepInput = z.input<typeof RunFromStepInput>;
