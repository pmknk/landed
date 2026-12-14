import { z } from 'zod';
import {
    Agent,
    AgentCheck,
    AgentRule,
    DEFAULT_CHECK_TRIES,
    Milestone,
} from '../library/agent.schema';
import { Block, McpServer } from '../library/block.schema';
import { Instruction, InstructionFileName } from '../library/instruction.schema';
import { AgentJobMemory } from '../library/memory.schema';
import { AgentMcpServer } from '../library/mcp-server.schema';
import { ReadSkillTarget, SkillDirName } from '../library/skill-location.schema';
import {
    PrStatusSpec,
    ReadItemTarget,
    WriteItemSpec,
    WriteRepoSpec,
} from '../library/item-location.schema';
import { Skill, SkillSettings } from '../library/skill.schema';
import { PipelineOutput, PushRepositories, RunNodeId } from '../pipeline/pipeline.schema';
import { ProjectId } from '../project/project.schema';
import { RepositoryBranch, RepositoryFolder, RepositoryKey } from '../project/repository.schema';
import { QuestionSuggestion, MAX_QUESTION_SUGGESTIONS } from './inbox.schema';
import {
    CiFailedJob,
    CiRun,
    OutputData,
    RepoChange,
    RunEvent,
    TicketId,
    WaitTarget,
} from './ticket.schema';
import { ChatJobSpec, ChatProgress } from './chat.schema';
import { ExportSkillSpec } from './repo-skills.schema';
import { JobWrite } from './write-spec.schema';
import { ClaudeUsage, JobLiveUsage } from './usage.schema';
import { OpenFolderSpec, TicketWorkspaceReport } from './ticket-worktree.schema';
import { AgentJobSplit, MergeSubTicketsSpec } from './sub-tickets.schema';
import { AgentJobTests, AgentTestFailures } from '../testing/test-tools';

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
//   POST /jobs/:jobId/child-runs  StartChildRunInput → 201 ChildRunStarted (a sub-pipeline tool)
//   GET  /child-runs/:id          → 200 ChildRunState (polled until it is over)
//   POST /child-runs/:id/stop     → 204 (its time limit passed)
//   GET  /api/worker-api/skill-blobs/:sha256 → 200 the bytes of a binary file of a skill of
//                                   the worker's workspace (a run's plugin, an export)
//
// A claim may name a child run (`ClaimJobInput`): it then gets only that run's jobs, which the
// worker runs while the agent that called the sub-pipeline waits. Test runs (a block, an agent,
// a skill's pick test or an MCP server's tool list, started from the library) are jobs too:
// their `testRun` says so, and they belong to no ticket. So is "Choose folder" (`pickFolder`):
// the worker shows its machine's folder dialog and finishes with `data.folderPick`, a
// `FolderPick` (a cancelled pick, or a worker with no display, still finishes).
//
// A job of another worker, or one that does not exist, is `404` `JobNotFound`; a report on a
// job that is over (finished, failed, lost or stopped) is `409` `JobOver`. Secret values never
// travel: a block names the worker secrets it reads and the worker reads them locally, and
// masks them in every log line it sends. The Anthropic API key stays on the worker: no field
// of this protocol carries it.

export const JobId = z.uuid();
export type JobId = z.infer<typeof JobId>;

/**
 * How often a worker asks for a job while it has none, in seconds, when Landed does not hold
 * its claim open (an older API: no `LONG_POLL_HEADER` on the answer).
 */
export const JOB_POLL_SECONDS = 5;
/**
 * How long Landed holds a worker's claim (and its MCP requests) open while there is nothing to
 * do, in seconds: it answers as soon as a job for the worker is queued. The worker asks for
 * `waitSeconds` up to this.
 */
export const LONG_POLL_SECONDS = 25;
/** Set (to `1`) on an answer whose request Landed held open: the worker may ask again at once. */
export const LONG_POLL_HEADER = 'x-landed-long-poll';
/**
 * Light jobs: short reads a worker runs beside its one job (several at once), never in a
 * ticket's folder — reading skills and items, listing an MCP server's tools, a pull request's
 * status, opening a folder.
 */
export const LIGHT_JOB_KINDS: readonly string[] = [
    'scanRepo',
    'scanGlobal',
    'readSkill',
    'readItem',
    'listTools',
    'prStatus',
    'openFolder',
];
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

/**
 * What a job runs: an agent with `claude -p`, an HTTP, script or MCP block, a Push & PR block
 * (`push`) or one look at the CI runs a Wait block waits on (`ciPoll`); for test runs also a
 * skill's pick test (`skillPick`), the tool list of an MCP server (`listTools`), the worker's
 * folder dialog (`pickFolder`), "Help me write" on a text field (`write`), reading a
 * repository's skills and agents (`scanRepo`) or saving a skill to it (`exportSkill`), removing
 * a ticket's folder and worktrees (`removeWorktree`) or opening a folder in an app on the
 * worker's machine (`openFolder`); and one message of an "Ask AI" conversation (`chat`,
 * chat.schema.ts).
 */
export const JobKind = z.enum([
    'agent',
    'http',
    'script',
    'mcp',
    'skillPick',
    'listTools',
    'pickFolder',
    'write',
    'push',
    'ciPoll',
    'scanRepo',
    'exportSkill',
    'chat',
    'scanGlobal',
    'readSkill',
    'writeRepo',
    'prStatus',
    'writeGlobal',
    'readItem',
    'removeWorktree',
    'openFolder',
    'mergeSubTickets',
]);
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
    /** A ticket job's type, labels and priority; absent on jobs that are not a ticket's. */
    type: z.string().nullable().optional(),
    labels: z.array(z.string()).optional(),
    priority: z.string().nullable().optional(),
    /** What earlier agents wrote for people on it (`update_ticket` sections). */
    agentNotes: z
        .array(z.object({ title: z.string(), body: z.string(), by: z.string() }))
        .optional(),
});
export type JobTicket = z.infer<typeof JobTicket>;

/**
 * One repository a job works in, with its folder on the worker that claimed the job. The worker
 * makes its worktree `<landed home>/tickets/<KEY>-<n>/<key>/` on the ticket's branch, made from
 * the main branch, the first time a job needs it.
 */
export const JobRepository = z.object({
    key: RepositoryKey,
    name: z.string(),
    folder: RepositoryFolder,
    mainBranch: RepositoryBranch,
    /** The first of the job's repositories: an agent starts in it, a script runs in it. */
    primary: z.boolean(),
    remoteUrl: z.string().nullable().default(null),
    /**
     * Whether an Owner or an Admin let its repository agents use its `.mcp.json` servers
     * ("Use the repository's .mcp.json"); off by default.
     */
    useMcpJson: z.boolean().default(false),
});
export type JobRepository = z.infer<typeof JobRepository>;

/**
 * The job's project and the repositories it works in, on this worker: none for a block set to
 * "None", which works in the ticket's scratch folder `<ticket folder>/_work/`.
 */
export const JobProject = z.object({
    /** Null for a test run outside a project. */
    id: ProjectId.nullable(),
    repositories: z.array(JobRepository),
});
export type JobProject = z.infer<typeof JobProject>;

/**
 * What a worker needs to claim a job that names no worker: a folder of each repository
 * (`repos`, by key), each worker secret the job reads (`secrets`, by name), and for a GitHub
 * call either `gh` signed in or the secret `github`.
 */
export const JobNeeds = z.object({
    repos: z.array(z.string()).default([]),
    secrets: z.array(z.string()).default([]),
    github: z.string().nullable().default(null),
    /**
     * The servers from workers an agent job uses, by name: not a need a worker must have to
     * claim it, but a claim prefers a worker that has them (the job fails clearly on one that
     * does not).
     */
    mcpServers: z.array(z.string()).optional(),
    /**
     * The machine agents (`~/.claude/agents/<name>.md`) a job runs, by name: a claim prefers a
     * worker whose machine scan listed them (the job fails clearly on one without the file).
     */
    machineAgents: z.array(z.string()).optional(),
});
export type JobNeeds = z.infer<typeof JobNeeds>;

/** A block an agent may call as a tool, with the name `claude` knows it by. */
export const JobTool = z.object({
    /** `mcp__landed__<name>`, from `blockToolNames`. */
    toolName: z.string(),
    block: Block,
});
export type JobTool = z.infer<typeof JobTool>;

/**
 * A library MCP server the agent may use: the server (its secrets by name), the agent's tool
 * filter, and the tools its last "Test connection" listed (null when never listed), so the
 * worker can name each allowed tool.
 */
export const JobMcpServer = z.object({
    server: McpServer,
    filter: AgentMcpServer.pick({ mode: true, tools: true }),
    knownTools: z.array(z.string()).nullable(),
});
export type JobMcpServer = z.infer<typeof JobMcpServer>;

/**
 * A server from workers the agent may use: by name only — the worker that runs the job copies
 * its definition from its own Claude Code config — with the agent's tool filter, the tools a
 * worker listed (null when never listed), and whether it is still turned on for agents.
 */
export const JobWorkerMcpServer = z.object({
    name: z.string(),
    filter: AgentMcpServer.pick({ mode: true, tools: true }),
    knownTools: z.array(z.string()).nullable(),
    enabled: z.boolean(),
});
export type JobWorkerMcpServer = z.infer<typeof JobWorkerMcpServer>;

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

/** A Repo skill an agent lists: the repository by key and the skill's folder in it. */
export const JobRepoSkill = z.object({
    repositoryKey: z.string(),
    folder: SkillDirName,
});
export type JobRepoSkill = z.infer<typeof JobRepoSkill>;

/** A Repo instruction an agent attaches: the repository by key and the file in it. */
export const JobRepoInstruction = z.object({
    repositoryKey: z.string(),
    name: InstructionFileName,
});
export type JobRepoInstruction = z.infer<typeof JobRepoInstruction>;

/**
 * A person's comment for the next step, as an agent block that comes right after their answer
 * gets it: who wrote it, at which person block, the output they picked (its label) and the text.
 */
export const AgentFeedback = z.object({
    by: z.string().max(500),
    block: z.string().max(500),
    output: z.string().max(500),
    note: z.string().max(20_000),
});
export type AgentFeedback = z.infer<typeof AgentFeedback>;

/**
 * A step a person started again ("Restart step", "Run from this step"): who, whether the agent
 * goes on in its session, and their note (empty for none), which the prompt shows as theirs.
 */
export const AgentRestart = z.object({
    kind: z.enum(['restart', 'runFrom']),
    by: z.string().max(500),
    resumed: z.boolean(),
    note: z.string().max(20_000),
});
export type AgentRestart = z.infer<typeof AgentRestart>;

/** The work of an agent block. */
export const AgentJobSpec = z.object({
    /**
     * The agent as the ticket started with it: model, access, instructions and limits. For a
     * repository agent, a stand-in with a new agent's defaults (its limits) that the worker
     * fills from the file (`repoAgent`).
     */
    agent: Agent,
    /**
     * A repository agent the step runs instead: the worker reads
     * `<repositoryKey>/.claude/agents/<name>.md` from the ticket's worktree and fails the job
     * when the ticket's branch does not have it (`library/repo-agent.ts` says what it maps).
     */
    repoAgent: z.object({ repositoryKey: z.string(), name: z.string() }).nullable().default(null),
    /**
     * A machine agent the step runs instead: the worker reads `~/.claude/agents/<name>.md`
     * (`$CLAUDE_CONFIG_DIR/agents` when set) on its own machine, maps it as a repository agent's
     * file, copies the skills its `skills:` names from `~/.claude/skills`, and fails the job,
     * naming the agent and the worker, when it does not have the file.
     */
    machineAgent: z.object({ name: z.string() }).nullable().default(null),
    /** Its Landed skills, each a folder with SKILL.md (`body`) and its files. */
    skills: z.array(Skill),
    /**
     * Its Repo skills. The worker copies each one whose repository the step works in from that
     * repository's worktree (the ticket's branch) into the run's plugin, unless the agent uses
     * every repository skill anyway (`useRepositorySkills`).
     */
    repoSkills: z.array(JobRepoSkill).default([]),
    /** Its Landed instructions: the worker adds each to the agent's instructions. */
    instructions: z.array(Instruction).default([]),
    /**
     * Its Repo instructions. Claude Code loads `CLAUDE.md` and `.claude/rules/` of the
     * repositories the step works in itself, so the worker only checks and logs each one.
     */
    repoInstructions: z.array(JobRepoInstruction).default([]),
    /** The blocks it may call as tools: its own, then the pipeline block's extra ones. */
    tools: z.array(JobTool),
    /** The library MCP servers it may use, with their tool filters. */
    mcpServers: z.array(JobMcpServer).default([]),
    /** The servers from workers it may use, with their tool filters. */
    workerMcpServers: z.array(JobWorkerMcpServer).default([]),
    /** The block's task instructions, with every `@ref` filled in. */
    task: z.string(),
    /** The block's outputs: it finishes with one of them and its fields (`--json-schema`). */
    outputs: z.array(PipelineOutput),
    /** Its notes from its last run on this ticket, when the block reads them. */
    lastRunNotes: z.string().nullable(),
    /**
     * The limits the run goes by, each null for no limit: `claude`'s turns and spend, and the
     * minutes the worker lets it work, not counting the time it waits for a person's answer.
     */
    limits: z.object({
        maxTurns: z.number().int().positive().nullable(),
        maxSpendUsd: z.number().positive().nullable(),
        maxMinutes: z.number().positive().nullable().default(null),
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
    /** The memories its block always reads, and whether it may save memories. */
    memory: AgentJobMemory.default({ alwaysReads: [], canSave: false }),
    /**
     * What the person wrote when the ticket came to this block from their answer to a person
     * block (a wire back after a review): the prompt shows it as their words; null when the
     * block came from elsewhere or the comment was empty.
     */
    feedback: AgentFeedback.nullable().default(null),
    /** "May split into sub-tickets": it gets `create_sub_tickets`; null when it may not. */
    split: AgentJobSplit.nullable().default(null),
    /** "May update the ticket": it gets `update_ticket`. */
    updateTicket: z.boolean().default(false),
    /** A person started this step again: who, how and their note; null otherwise. */
    restart: AgentRestart.nullable().default(null),
    /** Its tests permission and, for a Run tests step, what it runs; null: no test tools. */
    tests: AgentJobTests.nullable().default(null),
    /** The failures of a Run tests step that looped back to this block; null otherwise. */
    testFailures: AgentTestFailures.nullable().default(null),
});
export type AgentJobSpec = z.infer<typeof AgentJobSpec>;

/**
 * The work of a Push & PR block: which repositories (`changed`, `all`, or the `picked` keys),
 * the remote, whether it opens a pull request and as a draft, its title and body with every
 * `@ref` filled in, and the worker secret it reads when `gh` cannot be used.
 */
export const PushJobSpec = z.object({
    repositories: PushRepositories,
    repositoryKeys: z.array(z.string()),
    remote: z.string(),
    openPr: z.boolean(),
    draft: z.boolean(),
    title: z.string(),
    body: z.string(),
    tokenSecret: z.string(),
});
export type PushJobSpec = z.infer<typeof PushJobSpec>;

/** The output a Push & PR job finishes with when it pushed, and when there was nothing to push. */
export const PUSH_PUSHED_KEY = 'pushed';
export const PUSH_NOTHING_KEY = 'nothing';

/**
 * One look at a CI wait's runs: the pushed commits, by repository, the workflows it waits for
 * (every one when empty) and the worker secret it reads when `gh` cannot be used.
 */
export const CiPollSpec = z.object({
    targets: z.array(WaitTarget).min(1),
    workflows: z.array(z.string()),
    tokenSecret: z.string(),
});
export type CiPollSpec = z.infer<typeof CiPollSpec>;

/** The output a `ciPoll` job finishes with, and its data: a `CiPollResult`. */
export const CI_POLL_OUTPUT = 'polled';

/** The longest failed-job log a CI poll hands on, in lines. */
export const MAX_CI_LOG_LINES = 200;

/**
 * What one look at CI saw: every run on the pushed commits (of the workflows waited for) and,
 * once all are completed and some failed, the failed jobs and the tail of their logs, with
 * secret values masked.
 */
export const CiPollResult = z.object({
    runs: z.array(CiRun).max(500),
    failedJobs: z.array(CiFailedJob).max(500).default([]),
    log: z.string().max(100_000).default(''),
});
export type CiPollResult = z.infer<typeof CiPollResult>;

/** What a test run tests, as its job carries it. */
export const JobTestRun = z.object({
    id: z.uuid(),
    /**
     * `temp`: a new temporary folder; `project`: a throwaway worktree of the project; `none`:
     * no folder (a folder dialog); `repo`: the project's primary repository folder itself, as it
     * is, read only ("Help me write" that looks at the code; no worktree is made).
     */
    folder: z.enum(['temp', 'project', 'none', 'repo']),
    /** `skillPick`: the skill, and the tasks it is tried against. */
    skill: SkillSettings.nullable(),
    tasks: z.array(z.string()),
    /** `listTools`: the MCP server whose tools are listed. */
    server: McpServer.nullable(),
    /** `write`: what Claude is asked to write. */
    write: JobWrite.nullable().default(null),
    /** `exportSkill`: the skill, where it goes and what happens after the commit. */
    exportSkill: ExportSkillSpec.nullable().default(null),
    /** `readSkill`: the skill folder to read (a Repo skill's repository is the job's). */
    readSkill: ReadSkillTarget.nullable().default(null),
    /** `writeRepo`: the item to write (or remove) on its branch, and its pull request. */
    writeRepo: WriteRepoSpec.nullable().default(null),
    /** `prStatus`: the branches whose pull requests are read. */
    prStatus: PrStatusSpec.nullable().default(null),
    /** `writeGlobal`: the item to write (or remove) in `~/.claude` on this machine. */
    writeGlobal: WriteItemSpec.nullable().default(null),
    /** `readItem`: the agent or instruction file to read (a Repo item's repository is the job's). */
    readItem: ReadItemTarget.nullable().default(null),
    /**
     * `openFolder`: the app and the path, with the folders the path must be inside (the
     * worker's registered repository folders; `<landed home>` is always allowed).
     */
    openFolder: OpenFolderSpec.extend({ allowedRoots: z.array(z.string()).default([]) })
        .nullable()
        .default(null),
});
export type JobTestRun = z.infer<typeof JobTestRun>;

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
    /** Null for a test run in a temporary folder. */
    project: JobProject.nullable(),
    /** What a worker must have to claim it; it names no worker. */
    needs: JobNeeds.default({ repos: [], secrets: [], github: null }),
    /** `landed/WEB-12`; `landed/test-<id>` for a test run in a project's folder. */
    branch: z.string(),
    node: z.object({ id: RunNodeId, title: z.string() }),
    /** 1 for the block's first run on the ticket, then 2, 3… */
    attempt: z.number().int().positive(),
    inputs: z.record(z.string(), z.json()),
    /** For `agent` jobs. */
    agent: AgentJobSpec.nullable(),
    /** For `http`, `script` and `mcp` jobs: the block, with the names of the secrets it reads. */
    block: Block.nullable(),
    /** Test runs: what to test; null for a ticket's job. */
    testRun: JobTestRun.nullable().default(null),
    /**
     * Scripts: where the script runs — one of its repositories by key, or `@ticket` for the
     * ticket's folder; null for its first repository (or the scratch folder when it has none).
     */
    runIn: z.string().nullable().default(null),
    /** For `push` jobs. */
    push: PushJobSpec.nullable().default(null),
    /** For `ciPoll` jobs. */
    ciPoll: CiPollSpec.nullable().default(null),
    /** For `chat` jobs: one message of an "Ask AI" conversation. */
    chat: ChatJobSpec.nullable().default(null),
    /**
     * A sub-ticket an agent made: the branch its new ticket branch starts from (its parent's,
     * `landed/WEB-12`) instead of the main branch; null otherwise.
     */
    branchFrom: z.string().nullable().default(null),
    /** For `mergeSubTickets` jobs: the sub-tickets' branches to merge into the ticket's. */
    mergeSubTickets: MergeSubTicketsSpec.nullable().default(null),
});
export type WorkerJob = z.infer<typeof WorkerJob>;

/**
 * `POST /api/worker-api/jobs/claim`'s body: none, or the child run whose jobs to claim. With
 * `waitSeconds`, Landed holds the claim open up to that long until a job is there (answering
 * with `LONG_POLL_HEADER`); with `lightOnly`, only light jobs (`LIGHT_JOB_KINDS`).
 */
export const ClaimJobInput = z
    .object({
        childRunId: z.uuid().optional(),
        waitSeconds: z.number().int().min(0).max(LONG_POLL_SECONDS).optional(),
        lightOnly: z.boolean().optional(),
    })
    .default({});
export type ClaimJobInput = z.infer<typeof ClaimJobInput>;

/**
 * `POST /api/worker-api/jobs/:jobId/child-runs`: an agent called a sub-pipeline as a tool. Landed
 * runs it as a child run of the job's ticket, with the inputs the agent passed; the worker
 * claims its jobs and polls for its result, up to the sub-pipeline's time limit.
 */
export const StartChildRunInput = z.object({
    blockId: z.uuid(),
    inputs: z.record(z.string(), z.string().max(MAX_JOB_NOTES_LENGTH)),
});
export type StartChildRunInput = z.infer<typeof StartChildRunInput>;

/** The `201` of a child run: its id and how long the agent may wait for it. */
export const ChildRunStarted = z.object({
    id: z.uuid(),
    timeoutSeconds: z.number().int().positive(),
});
export type ChildRunStarted = z.infer<typeof ChildRunStarted>;

/**
 * `GET /api/worker-api/child-runs/:id`: `running`, or over — `finished` with the sub-pipeline's
 * output and its fields, or `failed` with why (its Failed output, a stop, a stuck block).
 */
export const ChildRunState = z.object({
    id: z.uuid(),
    state: z.enum(['running', 'finished', 'failed']),
    output: z.string().nullable(),
    label: z.string().nullable(),
    data: OutputData.nullable(),
    error: z.string().nullable(),
});
export type ChildRunState = z.infer<typeof ChildRunState>;

/**
 * The agent was changed in the library while it waited for a person's answer (and its ticket
 * does not pin agent versions): the version the job was built with, the one it goes on with,
 * what changed in plain words, and the job's agent part rebuilt from the new version. The
 * worker ends the waiting `claude` process and resumes the same session with the new
 * settings, the answer as the next message.
 */
export const JobAgentUpdate = z.object({
    fromVersion: z.number().int().positive(),
    toVersion: z.number().int().positive(),
    changes: z.array(z.string()).max(20),
    spec: AgentJobSpec,
});
export type JobAgentUpdate = z.infer<typeof JobAgentUpdate>;

/** A person's answer to the agent's question, delivered on the job. */
export const JobAnswer = z.object({
    questionId: z.uuid(),
    text: z.string(),
    answeredBy: z.string(),
    answeredAt: z.iso.datetime(),
    /** Set when the answer resumes the agent with a newer version of it. */
    agentUpdate: JobAgentUpdate.nullable().default(null),
});

/**
 * `GET …/inbox/:itemId/agent-update`: an open agent question whose agent was changed in the
 * library since the job was built (its ticket does not pin agent versions); the answer then
 * resumes it with the new version; `update` is null otherwise.
 */
export const InboxAgentUpdate = z.object({
    update: z
        .object({
            agentName: z.string(),
            fromVersion: z.number().int().positive(),
            toVersion: z.number().int().positive(),
        })
        .nullable(),
});
export type InboxAgentUpdate = z.infer<typeof InboxAgentUpdate>;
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
    /** `chat` jobs: the answer's text so far and its suggestions, which replace the last. */
    chat: ChatProgress.optional(),
    /** Jobs that run `claude`: the tokens, turns and model so far (replaces the last). */
    usage: JobLiveUsage.optional(),
    /** A ticket's job: its ticket folder and the worktrees it used, once they are ready. */
    workspace: TicketWorkspaceReport.optional(),
    /** Agents: the `claude` session the job runs in, once it is known (a restart resumes it). */
    sessionId: z.string().min(1).max(200).optional(),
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
    /** Agents and scripts: each repository's changes after the job. */
    repoChanges: z.array(RepoChange).max(20).default([]),
    /** Jobs that run `claude`: the tokens of all its runs, from Claude Code's results. */
    usage: ClaudeUsage.nullable().default(null),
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
    /** Agents and scripts: each repository's changes after the job. */
    repoChanges: z.array(RepoChange).max(20).default([]),
    /** Jobs that run `claude`: the tokens of all its runs, as far as they went. */
    usage: ClaudeUsage.nullable().default(null),
});
export type JobFailInput = z.input<typeof JobFailInput>;

/** The codes the job endpoints answer with besides the shared ones. */
export const JobErrorCode = z.enum(['JobNotFound', 'JobOver', 'ChildRunNotFound']);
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
