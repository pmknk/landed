import { z } from 'zod';
import { AgentModel } from '../library/agent.schema';
import { MachineAgentRef, PipelineTitle, RepoAgentRef } from '../pipeline/pipeline.schema';
import { RepositoryKey } from '../project/repository.schema';
import { NodeRunStatus, PushedBranch, TicketReason, TicketStatus } from './ticket.schema';

// Conductor (dynamic pipelines): a Planner agent drives one ticket with a plan built from
// Landed's own blocks. A session belongs to one ticket; the Planner is a `chat` job (a turn of
// the session's conversation, kind `conductor`) on a worker, with Ask AI's read tools and the
// Conductor tools below. An approved plan becomes the ticket's pipeline copy and is run by the
// run engine as any pipeline; a failed step brings the Planner back, which may propose a
// replan (a new plan version, shown as a diff). Limits (steps, replans, budget, minutes) are
// checked by the API: at any limit the session waits for a person, in every mode.

/** How much the Planner may decide alone. */
export const ConductorMode = z.enum(['approve', 'auto', 'autoConfirmAgents']);
export type ConductorMode = z.infer<typeof ConductorMode>;

export const MAX_CONDUCTOR_STEPS = 30;
export const MAX_CONDUCTOR_REPLANS = 10;
export const MAX_CONDUCTOR_TEXT = 4_000;
export const MAX_CONDUCTOR_STEERS = 100;
export const MAX_CONDUCTOR_QUESTIONS = 20;
export const MAX_CONDUCTOR_DRAFTS = 10;

/** The limits of one session; at any of them the session waits for a person. */
export const ConductorLimits = z.object({
    maxSteps: z.number().int().min(1).max(MAX_CONDUCTOR_STEPS).default(8),
    maxReplans: z.number().int().min(0).max(MAX_CONDUCTOR_REPLANS).default(2),
    budgetUsd: z.number().min(0.5).max(1000).default(8),
    maxMinutes: z
        .number()
        .int()
        .min(5)
        .max(24 * 60)
        .default(120),
});
export type ConductorLimits = z.infer<typeof ConductorLimits>;

export const DEFAULT_CONDUCTOR_LIMITS: ConductorLimits = {
    maxSteps: 8,
    maxReplans: 2,
    budgetUsd: 8,
    maxMinutes: 120,
};

/**
 * A ticket type's dynamic pipeline settings (Project settings › Ticket types › Dynamic): a
 * ticket of that type started from the normal UI goes through the Planner too.
 */
export const ConductorTypeSettings = z.object({
    type: z.string().trim().min(1).max(40),
    mode: ConductorMode.default('approve'),
    limits: ConductorLimits.default(DEFAULT_CONDUCTOR_LIMITS),
    /** Whether the Planner may draft a new agent for one ticket. */
    allowDraftAgents: z.boolean().default(true),
    /** Whether the Planner adds Write tests / Run tests when the area has tests. */
    useTests: z.boolean().default(true),
});
export type ConductorTypeSettings = z.infer<typeof ConductorTypeSettings>;

/** Where a step's agent comes from. */
export const ConductorAgentRef = z.union([
    z.object({ landedId: z.uuid() }),
    z.object({ repo: RepoAgentRef }),
    z.object({ machine: MachineAgentRef }),
    /** A draft agent of this session, by its name. */
    z.object({ draft: z.string().trim().min(1).max(64) }),
]);
export type ConductorAgentRef = z.infer<typeof ConductorAgentRef>;

/** Where a step runs, for its chip: Landed, a repository, a machine, a draft, built in. */
export const ConductorPlace = z.enum(['landed', 'repo', 'machine', 'draft', 'builtin']);
export type ConductorPlace = z.infer<typeof ConductorPlace>;

/** What a step is: an agent, the Write tests / Run tests blocks, or Push & PR. */
export const ConductorStepKind = z.enum(['agent', 'writeTests', 'runTests', 'push', 'flow']);
export type ConductorStepKind = z.infer<typeof ConductorStepKind>;

export const ConductorStepId = z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[A-Za-z0-9_-]+$/);
export type ConductorStepId = z.infer<typeof ConductorStepId>;

const outputKey = z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[a-z][A-Za-z0-9_]*$/);

/** One step of a plan as the Planner proposes it. */
export const ConductorStepInput = z.object({
    /** A short id (`fetch`, `write-code`); kept across plan versions for the same step. */
    id: ConductorStepId.optional(),
    title: PipelineTitle,
    kind: ConductorStepKind.default('agent'),
    /** A flow step: the Library flow (sub-pipeline) it runs, by its block id. */
    flow: z.object({ blockId: z.uuid() }).nullable().default(null),
    /** The agent it runs; null only for Push & PR. */
    agent: ConductorAgentRef.nullable().default(null),
    instruction: z.string().trim().min(1).max(MAX_CONDUCTOR_TEXT),
    /** Why the Planner chose this agent, in one or two sentences. */
    why: z.string().trim().max(1000).default(''),
    /** Skills and MCP servers it relies on, by name (shown; the agent's own settings apply). */
    skills: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
    mcp: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
    /** The repositories it works in, by key; null for the ticket's. */
    repos: z.array(RepositoryKey).max(20).nullable().default(null),
    /**
     * Agent steps: "May split into sub-tickets" — the agent may make sub-tickets that run in
     * parallel; the map waits for them (a Wait on sub-tickets after the step) and merges them.
     */
    split: z.boolean().default(false),
    /** Memories the step's agent reads in full every time it runs ("Always reads"), by id. */
    memoryIds: z.array(z.uuid()).max(10).default([]),
    /** Write tests / Run tests: the environment (a test-environment skill) and the tests. */
    tests: z
        .object({
            environment: z.string().trim().max(100).nullable().default(null),
            testIds: z.array(z.string().trim().min(1).max(100)).max(50).default([]),
        })
        .nullable()
        .default(null),
    /** Agent steps: the ways it may finish; one "Done" when left out. */
    outputs: z
        .array(z.object({ key: outputKey, label: z.string().trim().min(1).max(40) }))
        .max(6)
        .default([]),
    /** "Then one of": an output that goes to another step than the next one. */
    next: z
        .array(z.object({ output: outputKey, step: ConductorStepId }))
        .max(6)
        .default([]),
    /** A loop back: on this output, run that earlier step again, at most `max` times. */
    loop: z
        .object({
            output: outputKey,
            back: ConductorStepId,
            max: z.number().int().min(1).max(5),
        })
        .nullable()
        .default(null),
    estimateMinutes: z.number().min(0).max(600).nullable().default(null),
    estimateUsd: z.number().min(0).max(500).nullable().default(null),
});
export type ConductorStepInput = z.infer<typeof ConductorStepInput>;

/** A step as a plan keeps it: the Planner's step plus what people and steers added. */
export const ConductorStep = ConductorStepInput.extend({
    id: ConductorStepId,
    /** The agent's name and place, for the timeline. */
    agentName: z.string().max(200),
    place: ConductorPlace,
    /** Rules from steers, appended to the instruction when the step runs. */
    rules: z.array(z.string().max(500)).max(20).default([]),
    /** The Planner's instruction when a person changed it; null while unchanged. */
    original: z.string().max(MAX_CONDUCTOR_TEXT).nullable().default(null),
    editedBy: z.string().max(200).nullable().default(null),
    editedAt: z.iso.datetime().nullable().default(null),
});
export type ConductorStep = z.infer<typeof ConductorStep>;

/** A plan version. */
export const ConductorPlan = z.object({
    version: z.number().int().min(1),
    /** One line: "7 steps · about 25 minutes · around $3.40" is shown from the numbers. */
    summary: z.string().max(MAX_CONDUCTOR_TEXT),
    steps: z.array(ConductorStep).min(1).max(MAX_CONDUCTOR_STEPS),
    createdAt: z.iso.datetime(),
    approvedAt: z.iso.datetime().nullable().default(null),
    approvedBy: z.string().max(200).nullable().default(null),
    /** An existing pipeline of the project that fits the ticket too ("Use pipeline <name>"). */
    existingPipeline: z
        .object({ id: z.uuid(), name: z.string().max(100), why: z.string().max(1000) })
        .nullable()
        .default(null),
    /** The plan mirrors an existing pipeline the ticket runs as is. */
    fromPipeline: z.boolean().default(false),
});
export type ConductorPlan = z.infer<typeof ConductorPlan>;

/** What understanding the ticket gave. */
export const ConductorUnderstanding = z.object({
    summary: z.string().max(500),
    detail: z.string().max(MAX_CONDUCTOR_TEXT).default(''),
    criteria: z.array(z.string().max(500)).max(20).default([]),
    /** What the Planner read: a source per line ("Jira FCA-22816", "6 acceptance criteria"). */
    read: z
        .array(z.object({ label: z.string().max(120), detail: z.string().max(300).default('') }))
        .max(20)
        .default([]),
    /** The memories that shaped the understanding and the plan (list_memories / get_memory). */
    memories: z
        .array(
            z.object({
                id: z.string().max(100).default(''),
                name: z.string().max(120),
                why: z.string().max(300).default(''),
            }),
        )
        .max(20)
        .default([]),
    /** Counts of what it found ("8 agents · 9 skills · 4 MCP · 4 tests"). */
    inventory: z.string().max(300).default(''),
    at: z.iso.datetime(),
});
export type ConductorUnderstanding = z.infer<typeof ConductorUnderstanding>;

export const ConductorChoice = z.object({
    label: z.string().trim().min(1).max(200),
    detail: z.string().trim().max(500).default(''),
    suggested: z.boolean().default(false),
});
export type ConductorChoice = z.infer<typeof ConductorChoice>;

export const ConductorQuestion = z.object({
    id: z.uuid(),
    question: z.string().max(500),
    context: z.string().max(1000).default(''),
    choices: z.array(ConductorChoice).max(6),
    askedAt: z.iso.datetime(),
    /** The person's answer; null while it waits. */
    answer: z
        .object({
            choice: z.number().int().min(0).nullable(),
            text: z.string().max(MAX_CONDUCTOR_TEXT).nullable(),
            skipped: z.boolean().default(false),
            by: z.string().max(200),
            at: z.iso.datetime(),
        })
        .nullable()
        .default(null),
});
export type ConductorQuestion = z.infer<typeof ConductorQuestion>;

/** A steer: the person's words, the Planner's acknowledgement and the rules it added. */
export const ConductorSteer = z.object({
    id: z.uuid(),
    text: z.string().max(MAX_CONDUCTOR_TEXT),
    by: z.string().max(200),
    at: z.iso.datetime(),
    ack: z.string().max(1000).nullable().default(null),
    rules: z
        .array(
            z.object({
                step: ConductorStepId,
                title: z.string().max(100),
                text: z.string().max(500),
            }),
        )
        .max(20)
        .default([]),
});
export type ConductorSteer = z.infer<typeof ConductorSteer>;

/** A draft agent of one session: not in the Library until an Owner or Admin saves it. */
export const ConductorDraftAgent = z.object({
    name: z.string().trim().min(1).max(64),
    description: z.string().trim().max(300).default(''),
    model: AgentModel.default('sonnet'),
    instructions: z.string().trim().min(1).max(20_000),
    /** Landed skills by name, Landed MCP servers by name; unknown ones are left out. */
    skills: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
    mcp: z.array(z.string().trim().min(1).max(100)).max(10).default([]),
    /** The Landed agent it is based on, for its access settings; null for defaults. */
    basedOn: z.uuid().nullable().default(null),
    /** Whether it may edit files. */
    edits: z.boolean().default(true),
    why: z.string().trim().max(1000).default(''),
});
export type ConductorDraftAgent = z.infer<typeof ConductorDraftAgent>;

export const ConductorDraft = ConductorDraftAgent.extend({
    /** The id it runs with in the ticket's copy of the library. */
    id: z.uuid(),
    createdAt: z.iso.datetime(),
    /** The Library agent it was saved as; null while it is a draft. */
    savedAgentId: z.uuid().nullable().default(null),
});
export type ConductorDraft = z.infer<typeof ConductorDraft>;

/** One change of a replan, as the diff shows it. */
export const ConductorChange = z.object({
    type: z.enum(['add', 'change', 'remove']),
    step: ConductorStepId,
    title: z.string().max(100),
    note: z.string().max(500).default(''),
});
export type ConductorChange = z.infer<typeof ConductorChange>;

export const ConductorReplanStatus = z.enum(['proposed', 'approved', 'rejected', 'autoApplied']);
export type ConductorReplanStatus = z.infer<typeof ConductorReplanStatus>;

export const ConductorReplan = z.object({
    id: z.uuid(),
    /** 1 for the first replan of the session. */
    number: z.number().int().min(1),
    title: z.string().max(200),
    reason: z.string().max(MAX_CONDUCTOR_TEXT),
    /** What happened, as evidence (the failed step's error or test failures). */
    evidence: z.string().max(MAX_CONDUCTOR_TEXT).default(''),
    /** Where the run goes on from once it is applied. */
    fromStep: ConductorStepId,
    changes: z.array(ConductorChange).max(MAX_CONDUCTOR_STEPS * 2),
    /** The plan it proposes, whole. */
    plan: ConductorPlan,
    status: ConductorReplanStatus,
    createdAt: z.iso.datetime(),
    decidedAt: z.iso.datetime().nullable().default(null),
    decidedBy: z.string().max(200).nullable().default(null),
});
export type ConductorReplan = z.infer<typeof ConductorReplan>;

/** What a session is doing. */
export const ConductorStatus = z.enum([
    'planning',
    'waiting',
    'running',
    'replanning',
    'paused',
    'done',
    'stopped',
    'failed',
]);
export type ConductorStatus = z.infer<typeof ConductorStatus>;

/** What a waiting session waits for. */
export const ConductorWaitingOn = z.enum([
    'question',
    'plan',
    'replan',
    'limit',
    'draftAgents',
    'planner',
]);
export type ConductorWaitingOn = z.infer<typeof ConductorWaitingOn>;

export const ConductorLimitKind = z.enum(['steps', 'replans', 'budget', 'time']);
export type ConductorLimitKind = z.infer<typeof ConductorLimitKind>;

/** The moments of the flow, in order: each points at what it shows. */
export const ConductorMomentKind = z.enum([
    'goal',
    'understood',
    'question',
    'plan',
    'run',
    'replan',
    'steer',
    'changeSet',
    'limit',
    'note',
    'done',
]);
export type ConductorMomentKind = z.infer<typeof ConductorMomentKind>;

export const ConductorMoment = z.object({
    id: z.uuid(),
    kind: ConductorMomentKind,
    at: z.iso.datetime(),
    /** The question, steer or replan id; the plan version; the chat message of a change set. */
    ref: z.string().max(100).nullable().default(null),
    text: z.string().max(MAX_CONDUCTOR_TEXT).default(''),
});
export type ConductorMoment = z.infer<typeof ConductorMoment>;

/** One turn of the Planner: why it was asked. */
export const ConductorTurnKind = z.enum(['start', 'answer', 'steer', 'replan', 'edit', 'followUp']);
export type ConductorTurnKind = z.infer<typeof ConductorTurnKind>;

/** A Planner turn waiting to be sent (the Planner works one turn at a time). */
export const ConductorPendingTurn = z.object({
    kind: ConductorTurnKind,
    text: z.string().max(40_000),
    ref: z.string().max(100).nullable().default(null),
});
export type ConductorPendingTurn = z.infer<typeof ConductorPendingTurn>;

/** Everything a session holds besides its row's columns (stored as JSON). */
export const ConductorState = z.object({
    goal: z.string().max(MAX_CONDUCTOR_TEXT),
    jiraKey: z.string().max(40).nullable().default(null),
    designUrl: z.string().max(2000).nullable().default(null),
    mode: ConductorMode,
    limits: ConductorLimits,
    allowDraftAgents: z.boolean().default(true),
    status: ConductorStatus,
    waitingOn: ConductorWaitingOn.nullable().default(null),
    limitHit: ConductorLimitKind.nullable().default(null),
    /** The Planner turn running now: its chat message; null when the Planner is idle. */
    plannerMessageId: z.uuid().nullable().default(null),
    plannerTurn: ConductorTurnKind.nullable().default(null),
    pending: z.array(ConductorPendingTurn).max(20).default([]),
    plannerError: z.string().max(2000).nullable().default(null),
    plannerCostUsd: z.number().min(0).default(0),
    understanding: ConductorUnderstanding.nullable().default(null),
    questions: z.array(ConductorQuestion).max(MAX_CONDUCTOR_QUESTIONS).default([]),
    plans: z
        .array(ConductorPlan)
        .max(MAX_CONDUCTOR_REPLANS + 3)
        .default([]),
    /** The plan version that runs (or waits for approval). */
    currentPlan: z.number().int().min(0).default(0),
    replans: z
        .array(ConductorReplan)
        .max(MAX_CONDUCTOR_REPLANS + 5)
        .default([]),
    steers: z.array(ConductorSteer).max(MAX_CONDUCTOR_STEERS).default([]),
    drafts: z.array(ConductorDraft).max(MAX_CONDUCTOR_DRAFTS).default([]),
    moments: z.array(ConductorMoment).max(400).default([]),
    /** When the plan first ran, and when the session ended. */
    runStartedAt: z.iso.datetime().nullable().default(null),
    finishedAt: z.iso.datetime().nullable().default(null),
    /** The Done summary the Planner wrote (or Landed made). */
    doneSummary: z.string().max(MAX_CONDUCTOR_TEXT).nullable().default(null),
    savedPipeline: z
        .object({ id: z.uuid(), name: z.string().max(100), skipped: z.array(z.string()) })
        .nullable()
        .default(null),
    /** The ticket's last state the scheduler acted on (so it acts once per state). */
    seenTicketVersion: z.number().int().min(0).default(0),
    /**
     * At Done, when no pipeline of the project matches the plan: a suggestion to save it, with
     * a name, the ticket types it fits, and how often the same plan ran in earlier sessions.
     */
    pipelineSuggestion: z
        .object({
            name: z.string().max(40),
            types: z.array(z.string().max(40)).max(10),
            timesRun: z.number().int().min(1),
            matches: z.string().max(100).nullable(),
        })
        .nullable()
        .default(null),
    /** The Planner's last free text (its answer when it wrote no structured moment). */
    plannerNote: z.string().max(MAX_CONDUCTOR_TEXT).nullable().default(null),
});
export type ConductorState = z.infer<typeof ConductorState>;

/** A step's run as the session shows it. */
export const ConductorStepRun = z.object({
    step: z.string(),
    runId: z.uuid(),
    attempt: z.number().int(),
    status: NodeRunStatus,
    output: z.string().nullable(),
    error: z.string().nullable(),
    costUsd: z.number().nullable(),
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime().nullable(),
    /** The step's notes (its summary), cut short. */
    notes: z.string().nullable(),
    superseded: z.boolean(),
    /** Test failures it reported (Run tests), cut short. */
    failures: z.string().nullable().default(null),
    summary: z.string().nullable().default(null),
});
export type ConductorStepRun = z.infer<typeof ConductorStepRun>;

/** `GET …/conductor/sessions/:id`: a session with its ticket's run. */
export const ConductorSessionView = z.object({
    id: z.uuid(),
    workspaceId: z.uuid(),
    projectId: z.uuid(),
    projectName: z.string(),
    conversationId: z.uuid(),
    workerId: z.uuid(),
    workerName: z.string(),
    title: z.string(),
    createdBy: z.string(),
    createdByName: z.string(),
    /** Whether the viewer started it (only they apply change sets of its conversation). */
    mine: z.boolean(),
    ticket: z.object({
        id: z.uuid(),
        key: z.string(),
        number: z.number().int(),
        title: z.string(),
        type: z.string().nullable(),
        status: TicketStatus,
        reason: TicketReason.nullable(),
        currentNodeId: z.string().nullable(),
        branch: z.string(),
        repos: z.array(z.string()),
        pullRequests: z.array(PushedBranch),
        runCostUsd: z.number(),
        budgetUsd: z.number().nullable(),
    }),
    state: ConductorState,
    runs: z.array(ConductorStepRun),
    /** Planner cost + the ticket's runs. */
    costUsd: z.number(),
    plannerBusy: z.boolean(),
    /** The Planner's text streaming in, while it works. */
    plannerText: z.string().nullable(),
    plannerStatusLine: z.string().nullable(),
    /** Chat messages whose change sets belong to the session (Library change sets). */
    changeSets: z.array(
        z.object({ messageId: z.uuid(), at: z.iso.datetime(), count: z.number().int() }),
    ),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
});
export type ConductorSessionView = z.infer<typeof ConductorSessionView>;

export const ConductorSessionSummary = z.object({
    id: z.uuid(),
    title: z.string(),
    ticketKey: z.string(),
    projectId: z.uuid(),
    status: ConductorStatus,
    waitingOn: ConductorWaitingOn.nullable(),
    line: z.string(),
    costUsd: z.number(),
    updatedAt: z.iso.datetime(),
    createdAt: z.iso.datetime(),
});
export type ConductorSessionSummary = z.infer<typeof ConductorSessionSummary>;

export const ConductorSessionList = z.object({
    sessions: z.array(ConductorSessionSummary),
    /** Sessions waiting for a person or running: the sidebar badge. */
    active: z.number().int(),
    waiting: z.number().int(),
});
export type ConductorSessionList = z.infer<typeof ConductorSessionList>;

/** `POST …/conductor/sessions`: a new session, for a new ticket or an existing one. */
export const StartConductorInput = z.object({
    projectId: z.uuid(),
    goal: z.string().trim().min(1).max(MAX_CONDUCTOR_TEXT),
    /** An existing ticket of the project; null creates one. */
    ticketNumber: z.number().int().positive().nullable().default(null),
    repos: z.array(RepositoryKey).max(20).nullable().default(null),
    workerId: z.uuid(),
    mode: ConductorMode.default('approve'),
    jiraKey: z.string().trim().max(40).nullable().default(null),
    designUrl: z.string().trim().max(2000).nullable().default(null),
    type: z.string().trim().max(40).nullable().default(null),
});
export type StartConductorInput = z.infer<typeof StartConductorInput>;

/** `POST …/sessions/:id/answer`. */
export const AnswerConductorInput = z.object({
    questionId: z.uuid(),
    choice: z.number().int().min(0).nullable().default(null),
    text: z.string().trim().max(MAX_CONDUCTOR_TEXT).nullable().default(null),
    skip: z.boolean().default(false),
});
export type AnswerConductorInput = z.infer<typeof AnswerConductorInput>;

export const SteerConductorInput = z.object({
    text: z.string().trim().min(1).max(MAX_CONDUCTOR_TEXT),
});
export type SteerConductorInput = z.infer<typeof SteerConductorInput>;

export const EditConductorStepInput = z.object({
    step: ConductorStepId,
    instruction: z.string().trim().min(1).max(MAX_CONDUCTOR_TEXT),
});
export type EditConductorStepInput = z.infer<typeof EditConductorStepInput>;

export const ConductorActionInput = z.object({
    action: z.enum([
        'runPlan',
        'askChanges',
        'approveReplan',
        'rejectReplan',
        'pause',
        'resume',
        'stop',
        'allowReplan',
        'raiseLimit',
        'revertStep',
        'usePipeline',
        'setMode',
    ]),
    note: z.string().trim().max(MAX_CONDUCTOR_TEXT).default(''),
    step: ConductorStepId.optional(),
    mode: ConductorMode.optional(),
});
export type ConductorActionInput = z.infer<typeof ConductorActionInput>;

export const SaveConductorPipelineInput = z.object({
    name: z.string().trim().min(1).max(40),
});
export type SaveConductorPipelineInput = z.infer<typeof SaveConductorPipelineInput>;

// The Planner's tools (`landed mcp-tools --mode chat` on a conductor turn), answered by
// `POST worker-api/jobs/:jobId/conductor/:tool`.

export const CONDUCTOR_TOOLS = [
    'get_session',
    'report_understanding',
    'ask_question',
    'propose_plan',
    'propose_replan',
    'create_draft_agent',
    'acknowledge_steer',
    'report_done',
] as const;
export const ConductorTool = z.enum(CONDUCTOR_TOOLS);
export type ConductorTool = z.infer<typeof ConductorTool>;

export const ReportUnderstandingInput = ConductorUnderstanding.omit({ at: true });
export const AskQuestionInput = z.object({
    question: z.string().trim().min(1).max(500),
    context: z.string().trim().max(1000).default(''),
    choices: z.array(ConductorChoice).min(1).max(6),
});
export const ProposePlanInput = z.object({
    /** An existing pipeline of the project that fits too; the person may run it instead. */
    existingPipeline: z
        .object({ id: z.uuid(), why: z.string().trim().max(1000).default('') })
        .nullable()
        .default(null),
    summary: z.string().trim().max(MAX_CONDUCTOR_TEXT),
    steps: z.array(ConductorStepInput).min(1).max(MAX_CONDUCTOR_STEPS),
});
export const ProposeReplanInput = z.object({
    title: z.string().trim().min(1).max(200),
    reason: z.string().trim().min(1).max(MAX_CONDUCTOR_TEXT),
    evidence: z.string().trim().max(MAX_CONDUCTOR_TEXT).default(''),
    summary: z.string().trim().max(MAX_CONDUCTOR_TEXT).default(''),
    /** The whole new plan: steps kept by id, changed, added or left out. */
    steps: z.array(ConductorStepInput).min(1).max(MAX_CONDUCTOR_STEPS),
    /** The step to run from; the first changed or added one when left out. */
    fromStep: ConductorStepId.optional(),
});
export const AcknowledgeSteerInput = z.object({
    steerId: z.uuid(),
    ack: z.string().trim().min(1).max(1000),
    rules: z
        .array(z.object({ step: ConductorStepId, text: z.string().trim().min(1).max(500) }))
        .max(20)
        .default([]),
});
export const ReportDoneInput = z.object({
    summary: z.string().trim().min(1).max(MAX_CONDUCTOR_TEXT),
});

/** A Conductor tool's answer to the worker. */
export const ConductorToolAnswer = z.object({ text: z.string(), isError: z.boolean() });
export type ConductorToolAnswer = z.infer<typeof ConductorToolAnswer>;

/** The codes Conductor's endpoints answer with: 404 for a session the workspace does not have, 409 with `message` for an action that does not fit the session now. */
export const ConductorErrorCode = z.enum(['ConductorNotFound', 'ConductorRefused']);
export type ConductorErrorCode = z.infer<typeof ConductorErrorCode>;
