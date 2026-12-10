import { z } from 'zod';
import {
    Agent,
    AgentCheck,
    AgentRule,
    DEFAULT_CHECK_TRIES,
    Milestone,
} from '../library/agent.schema';
import { Block } from '../library/block.schema';
import { Skill } from '../library/skill.schema';
import { PipelineNodeId, PipelineOutput } from '../pipeline/pipeline.schema';
import { ProjectId } from '../project/project.schema';
import { QuestionSuggestion, MAX_QUESTION_SUGGESTIONS } from './inbox.schema';
import { OutputData, RunEvent, TicketId } from './ticket.schema';

// The worker job protocol: how a worker gets the work of a ticket's agent and library blocks
// and reports on it. Every route is under `/api/worker-api/jobs` and takes the worker's token
// as `Authorization: Bearer <token>`, as `hello` and `heartbeat` do.
//
//   POST /jobs/claim              → 200 WorkerJob, or 204 when there is nothing to do
//   GET  /jobs/:jobId             → 200 WorkerJobState (polled while waiting for an answer)
//   POST /jobs/:jobId/heartbeat   → 200 WorkerJobState (still at work; says if it was stopped)
//   POST /jobs/:jobId/progress    JobProgressInput → 204 (log lines and a status line)
//   POST /jobs/:jobId/questions   JobQuestionInput → 201 JobQuestionAnswer ("Ask a person")
//   POST /jobs/:jobId/finish      JobFinishInput → 200 JobFinishAnswer
//   POST /jobs/:jobId/fail        JobFailInput → 204
//
// A job of another worker, or one that does not exist, is `404` `JobNotFound`; a report on a
// job that is over (finished, failed, lost or stopped) is `409` `JobOver`. Secret values never
// travel: a block names the worker secrets it reads and the worker reads them locally, and
// masks them in every log line it sends. The Anthropic API key stays on the worker: no field
// of this protocol carries it.

export const JobId = z.uuid();
export type JobId = z.infer<typeof JobId>;

/** How often a worker asks for a job while it has none, in seconds. */
export const JOB_POLL_SECONDS = 5;
/** How often a worker sends a job's heartbeat while it runs it, in seconds. */
export const JOB_HEARTBEAT_SECONDS = 30;
/**
 * A running job is lost once this long passes without a heartbeat or a report: its ticket is
 * stuck until a person decides. A job waiting for an answer is never lost.
 */
export const JOB_LOST_AFTER_SECONDS = 5 * 60;
/** The longest log line kept; a longer one is cut. */
export const MAX_JOB_LOG_LINE_LENGTH = 2000;
/** How many log lines one progress report may carry. */
export const MAX_JOB_LOG_LINES_PER_REPORT = 1000;
/** How much of a job's log is kept, in characters: the oldest lines go first. */
export const MAX_JOB_LOG_LENGTH = 200_000;
/** The longest status line kept; a longer one is cut. */
export const MAX_JOB_STATUS_LINE_LENGTH = 200;
/** The longest notes an agent leaves for its next run, in characters. */
export const MAX_JOB_NOTES_LENGTH = 20_000;
/** The longest error a worker reports, in characters. */
export const MAX_JOB_ERROR_LENGTH = 20_000;

/** What a job runs: an agent with `claude -p`, an HTTP block or a script block. */
export const JobKind = z.enum(['agent', 'http', 'script']);
export type JobKind = z.infer<typeof JobKind>;

/**
 * Where a job is: `queued` until a worker claims it, `running`, `waiting_for_answer` after the
 * agent asked a person (the answer arrives on the job, then it is `running` again), and over
 * as `finished`, `failed`, `lost` (no heartbeat for `JOB_LOST_AFTER_SECONDS`) or `cancelled`
 * (its ticket was stopped, or moved on without it).
 */
export const JobState = z.enum([
    'queued',
    'running',
    'waiting_for_answer',
    'finished',
    'failed',
    'lost',
    'cancelled',
]);
export type JobState = z.infer<typeof JobState>;

/** Whether a job is over: the worker stops working on it. */
export const isJobOver = (state: JobState): boolean =>
    state === JobState.enum.finished ||
    state === JobState.enum.failed ||
    state === JobState.enum.lost ||
    state === JobState.enum.cancelled;

/** The ticket a job works on, and where. */
export const JobTicket = z.object({
    id: TicketId,
    /** `WEB-12`. */
    key: z.string(),
    title: z.string(),
    description: z.string(),
});
export type JobTicket = z.infer<typeof JobTicket>;

/** The project's repository on the worker. */
export const JobProject = z.object({
    id: ProjectId,
    /** The repository folder on the worker, an absolute path. */
    folder: z.string(),
    /** The branch tickets start from and land on. */
    mainBranch: z.string(),
});
export type JobProject = z.infer<typeof JobProject>;

/** A block an agent may call as a tool, with the name `claude` knows it by. */
export const JobTool = z.object({
    /** `mcp__landed__<name>`, from `blockToolNames`. */
    toolName: z.string(),
    block: Block,
});
export type JobTool = z.infer<typeof JobTool>;

/** A milestone the agent may report, with the name `claude` knows its tool by. */
export const JobMilestone = z.object({
    /** `mcp__landed__milestone_<key>`, from `milestoneToolName`. */
    toolName: z.string(),
    milestone: Milestone,
});
export type JobMilestone = z.infer<typeof JobMilestone>;

/** A rule, with the library block it runs as the ticket started with it. */
export const JobRule = z.object({ rule: AgentRule, block: Block });
export type JobRule = z.infer<typeof JobRule>;

/** A check before the hand-off; a custom check carries its script block. */
export const JobCheck = z.object({ check: AgentCheck, block: Block.nullable() });
export type JobCheck = z.infer<typeof JobCheck>;

/** The work of an agent block. */
export const AgentJobSpec = z.object({
    /** The agent as the ticket started with it: model, access, instructions and limits. */
    agent: Agent,
    /** Its skills, each a folder with SKILL.md (`body`) and its files. */
    skills: z.array(Skill),
    /** The blocks it may call as tools: its own, then the pipeline block's extra ones. */
    tools: z.array(JobTool),
    /** The block's task instructions, with every `@ref` filled in. */
    task: z.string(),
    /** The block's outputs: it finishes with one of them and its fields (`--json-schema`). */
    outputs: z.array(PipelineOutput),
    /** Its notes from its last run on this ticket, when the block reads them. */
    lastRunNotes: z.string().nullable(),
    limits: z.object({
        maxTurns: z.number().int().positive(),
        maxSpendUsd: z.number().positive(),
    }),
    /** Its milestones: the agent's, then the block's own. */
    milestones: z.array(JobMilestone).default([]),
    /** What happens when it reports a milestone: the agent's rules, then the block's. */
    rules: z.array(JobRule).default([]),
    /** What its answer must pass before the worker finishes the job. */
    checks: z.array(JobCheck).default([]),
    /** How many times it may fix an answer that failed a check, in the same session. */
    checkTries: z.number().int().min(0).default(DEFAULT_CHECK_TRIES),
    /**
     * The session of its last run on this ticket, to resume (`claude --resume`) when a wire
     * that goes back says "Continue the same session"; null for a new run.
     */
    resumeSessionId: z.string().max(200).nullable().default(null),
});
export type AgentJobSpec = z.infer<typeof AgentJobSpec>;

/**
 * `POST /api/worker-api/jobs/claim`: the next job of this worker, oldest first. The worker works
 * in a folder of the ticket's branch (`branch`, made from `project.mainBranch` when it does not
 * exist yet). `inputs` are the block's inputs with every `@ref` resolved: an agent's by the
 * reference as written (`@Write spec.spec`), a library block's by input name.
 */
export const WorkerJob = z.object({
    id: JobId,
    kind: JobKind,
    ticket: JobTicket,
    project: JobProject,
    /** `landed/WEB-12`. */
    branch: z.string(),
    node: z.object({ id: PipelineNodeId, title: z.string() }),
    /** 1 for the block's first run on the ticket, then 2, 3… */
    attempt: z.number().int().positive(),
    inputs: z.record(z.string(), z.json()),
    /** For `agent` jobs. */
    agent: AgentJobSpec.nullable(),
    /** For `http` and `script` jobs: the block, with the names of the secrets it reads. */
    block: Block.nullable(),
});
export type WorkerJob = z.infer<typeof WorkerJob>;

/** A person's answer to the agent's question, delivered on the job. */
export const JobAnswer = z.object({
    questionId: z.uuid(),
    text: z.string(),
    answeredBy: z.string(),
    answeredAt: z.iso.datetime(),
});
export type JobAnswer = z.infer<typeof JobAnswer>;

/**
 * `GET /api/worker-api/jobs/:jobId` and the answer to a job's heartbeat: its state, whether
 * the worker should stop it (`cancelled`), and the answer to its last question once a person
 * gave it; the worker then resumes the agent's session (`claude --resume`) with it.
 */
export const WorkerJobState = z.object({
    id: JobId,
    state: JobState,
    cancelled: z.boolean(),
    answer: JobAnswer.nullable(),
});
export type WorkerJobState = z.infer<typeof WorkerJobState>;

/**
 * `POST /api/worker-api/jobs/:jobId/progress`: log lines to append and the status line to show.
 * Lines must have secret values masked by the worker; the server cuts long lines and keeps the
 * last `MAX_JOB_LOG_LENGTH` characters. A report also counts as a heartbeat.
 */
export const JobProgressInput = z.object({
    lines: z.array(z.string()).max(MAX_JOB_LOG_LINES_PER_REPORT).default([]),
    statusLine: z.string().nullable().optional(),
    /** What happened inside an agent's run (milestones, checks), kept on the block's run. */
    events: z.array(RunEvent).max(100).default([]),
});
export type JobProgressInput = z.input<typeof JobProgressInput>;

/**
 * `POST /api/worker-api/jobs/:jobId/questions`: the agent's built-in "Ask a person" tool. The
 * question goes to the workspace's Inbox and the job waits for the answer.
 */
export const JobQuestionInput = z.object({
    question: z.string().trim().min(1).max(20_000),
    suggestions: z.array(QuestionSuggestion).max(MAX_QUESTION_SUGGESTIONS).default([]),
    /** The agent's session so far, so its answer resumes it. */
    sessionId: z.string().max(200).nullable().default(null),
});
export type JobQuestionInput = z.input<typeof JobQuestionInput>;

/** The `201` of a question: its id, which the answer names. */
export const JobQuestionAnswer = z.object({ questionId: z.uuid() });
export type JobQuestionAnswer = z.infer<typeof JobQuestionAnswer>;

/**
 * `POST /api/worker-api/jobs/:jobId/finish`: the output the job finished with and that output's
 * fields. Agents also report their cost, turns, session and notes for their next run.
 */
export const JobFinishInput = z.object({
    output: z.string().min(1).max(40),
    data: OutputData.default({}),
    costUsd: z.number().min(0).max(100_000).nullable().default(null),
    turns: z.number().int().min(0).max(100_000).nullable().default(null),
    sessionId: z.string().max(200).nullable().default(null),
    notes: z.string().max(MAX_JOB_NOTES_LENGTH).nullable().default(null),
});
export type JobFinishInput = z.input<typeof JobFinishInput>;

/**
 * The answer to a finish. `accepted: false` when the output is not one of the block's, or a
 * field of it is missing (`missingFields`): the attempt counts as failed — an agent block's
 * ticket is stuck, a library block takes its Failed output.
 */
export const JobFinishAnswer = z.object({
    accepted: z.boolean(),
    unknownOutput: z.boolean(),
    missingFields: z.array(z.string()),
});
export type JobFinishAnswer = z.infer<typeof JobFinishAnswer>;

/** `POST /api/worker-api/jobs/:jobId/fail`: the job could not run, and why. */
export const JobFailInput = z.object({
    error: z.string().min(1).max(MAX_JOB_ERROR_LENGTH),
    costUsd: z.number().min(0).max(100_000).nullable().default(null),
    turns: z.number().int().min(0).max(100_000).nullable().default(null),
    /** Agents: the session so far, so a later run may resume it. */
    sessionId: z.string().max(200).nullable().default(null),
    /** Agents: the answer did not pass its checks after every try; the ticket is stuck. */
    invalidOutput: z.boolean().default(false),
});
export type JobFailInput = z.input<typeof JobFailInput>;

/** The codes the job endpoints answer with besides the shared ones. */
export const JobErrorCode = z.enum(['JobNotFound', 'JobOver']);
export type JobErrorCode = z.infer<typeof JobErrorCode>;

/** A JSON Schema, as plain data. */
export type JsonSchema = { readonly [key: string]: JsonSchemaValue };
type JsonSchemaValue = string | number | boolean | null | JsonSchema | readonly JsonSchemaValue[];

/**
 * The JSON Schema an agent's final answer must match (`claude --json-schema`): the key of one
 * of the block's outputs, that output's fields as strings in `data`, and the notes for its next
 * run. Its root is a plain object, as a tool's input schema must be (no `oneOf` at the root):
 * `data` lists the fields of every output, each saying which output it belongs to, and the
 * worker checks that the picked output's fields are all there.
 */
export function jobOutputJsonSchema(outputs: readonly PipelineOutput[]): JsonSchema {
    const fields = new Map<string, string[]>();
    for (const output of outputs) {
        for (const field of output.fields) {
            const said = `For "${output.key}": ${field.description || field.name}`;
            fields.set(field.name, [...(fields.get(field.name) ?? []), said]);
        }
    }
    return {
        type: 'object',
        properties: {
            output: {
                type: 'string',
                enum: outputs.map(({ key }) => key),
                description: `The one output you finish with: ${outputs
                    .map(({ key, label }) => `"${key}" (${label})`)
                    .join(', ')}.`,
            },
            data: {
                type: 'object',
                description: "The fields of the output you picked, and only that output's.",
                properties: Object.fromEntries(
                    [...fields].map(([name, said]) => [
                        name,
                        { type: 'string', description: said.join(' ') },
                    ]),
                ),
                additionalProperties: false,
            },
            notes: {
                type: 'string',
                description:
                    'Notes for your next run on this ticket, if it comes back: what you did, what you learned, what is left.',
            },
        },
        required: ['output', 'data', 'notes'],
        additionalProperties: false,
    };
}
