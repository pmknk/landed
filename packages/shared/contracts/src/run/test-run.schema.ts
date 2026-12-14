import { z } from 'zod';
import { AgentJobTests } from '../testing/test-tools';
import { AgentSettings } from '../library/agent.schema';
import {
    HttpBlockSettings,
    McpBlockSettings,
    McpServer,
    ScriptBlockSettings,
} from '../library/block.schema';
import { SkillSettings } from '../library/skill.schema';
import { McpServerId, McpToolAnnotations } from '../library/mcp-server.schema';
import { AgentRepositories } from '../pipeline/pipeline.schema';
import { ProjectId } from '../project/project.schema';
import { WorkerId } from '../worker/worker.schema';
import { OutputData, RunEvent, TicketId } from './ticket.schema';
import { ExportSkillSpec } from './repo-skills.schema';
import { WriteSpec } from './write-spec.schema';
import { RepositoryId } from '../project/repository.schema';
import { ReadSkillTarget } from '../library/skill-location.schema';
import {
    PrStatusSpec,
    ReadItemTarget,
    WriteItemSpec,
    WriteRepoSpec,
} from '../library/item-location.schema';
import { OpenFolderSpec } from './ticket-worktree.schema';

// Test runs: a job that is not part of a ticket, started from the library on a worker the
// person picks, which must be online. It runs in a new temporary folder or in a throwaway
// worktree of a project (an agent's on a `landed/test-<id>` branch, deleted afterwards), and
// never touches a ticket's branch. The web app polls it until it is over.
//
// "Choose folder" (`pickFolder`) is a test run too: the worker opens its own machine's folder
// dialog, then tells what the person picked (`folderPick`). It runs in no folder at all.
//
//   POST /api/workspaces/:workspaceId/test-runs              CreateTestRunInput → 201 TestRun
//   GET  /api/workspaces/:workspaceId/test-runs/:id          → 200 TestRun
//   POST /api/workspaces/:workspaceId/test-runs/:id/cancel   → 200 TestRun (stops its job)
//
// Schemas set no messages: every refusal is identified by its zod issue code, path and params.

export const TestRunId = z.uuid();
export type TestRunId = z.infer<typeof TestRunId>;

/** How many tasks a skill's pick test tries, at most. */
export const MAX_SKILL_PICK_TASKS = 5;
/** The longest task of a test run, in characters. */
export const MAX_TEST_TASK_LENGTH = 5_000;
/** What one task of a skill's pick test may spend, in US dollars. */
export const SKILL_PICK_BUDGET_USD = 0.05;
/** The most turns one task of a skill's pick test takes. */
export const SKILL_PICK_MAX_TURNS = 2;
/** The model a skill's pick test runs on. */
export const SKILL_PICK_MODEL = 'haiku';

/** How long the worker's folder dialog waits for a person, in seconds. */
export const PICK_FOLDER_TIMEOUT_SECONDS = 5 * 60;

/**
 * What is tested: a block (HTTP, script or MCP) with inputs, an agent with a task, whether
 * agents pick a skill for a few tasks, or the tools an MCP server has; or `pickFolder`, a
 * folder chosen in the worker's own folder dialog; or `write`, "Help me write" on a text field
 * (write-spec.schema.ts).
 */
export const TestRunKind = z.enum([
    'block',
    'agent',
    'skillPick',
    'listTools',
    'pickFolder',
    'write',
    'scanRepo',
    'exportSkill',
    'scanGlobal',
    'readSkill',
    'writeRepo',
    'prStatus',
    'writeGlobal',
    'readItem',
    'removeWorktree',
    'openFolder',
]);
export type TestRunKind = z.infer<typeof TestRunKind>;

/** Where a test run is: as its job is. */
export const TestRunState = z.enum([
    'queued',
    'running',
    'finished',
    'failed',
    'cancelled',
    'lost',
]);
export type TestRunState = z.infer<typeof TestRunState>;

/** Whether a test run is over. */
export const isTestRunOver = (state: TestRunState): boolean =>
    state !== TestRunState.enum.queued && state !== TestRunState.enum.running;

const where = {
    workerId: WorkerId,
    /** The project whose folder it runs in (a throwaway worktree); null for a temporary one. */
    projectId: ProjectId.nullable(),
};

const TestTask = z.string().trim().min(1).max(MAX_TEST_TASK_LENGTH);

/** The block to test, as the editor holds it: HTTP, script or MCP. */
export const TestableBlock = z.discriminatedUnion('kind', [
    HttpBlockSettings,
    ScriptBlockSettings,
    McpBlockSettings,
]);
export type TestableBlock = z.infer<typeof TestableBlock>;

/** `POST …/test-runs`: what to test, on which worker, where. */
export const CreateTestRunInput = z.discriminatedUnion('kind', [
    z.object({
        kind: z.literal(TestRunKind.enum.block),
        ...where,
        block: TestableBlock,
        inputs: z.record(z.string().max(40), z.string().max(20_000)),
    }),
    z.object({
        kind: z.literal(TestRunKind.enum.agent),
        ...where,
        /** The agent as the editor holds it (a draft runs as it is). */
        agent: AgentSettings,
        task: TestTask,
        /** In a project: the repositories it works in, by key; null for the project's defaults. */
        repositories: AgentRepositories.nullable().default(null),
        /** Its test tools (a tests run from the library): null for none. */
        tests: AgentJobTests.nullable().default(null),
    }),
    z.object({
        kind: z.literal(TestRunKind.enum.skillPick),
        ...where,
        skill: SkillSettings,
        tasks: z.array(TestTask).min(1).max(MAX_SKILL_PICK_TASKS),
    }),
    z.object({
        kind: z.literal(TestRunKind.enum.listTools),
        ...where,
        server: McpServer,
        /**
         * "Test connection" of a library MCP server: the API tests the stored server (in place
         * of `server`) and keeps the tools found, or the error, on it. Null for a block's list.
         */
        mcpServerId: McpServerId.nullable().default(null),
    }),
    z.object({
        kind: z.literal(TestRunKind.enum.pickFolder),
        workerId: WorkerId,
        /** A folder is picked before a project has one: never in a project's folder. */
        projectId: z.null().default(null),
    }),
    z.object({
        kind: z.literal(TestRunKind.enum.write),
        ...where,
        write: WriteSpec,
    }),
    z.object({
        kind: z.literal(TestRunKind.enum.scanRepo),
        workerId: WorkerId,
        projectId: z.null().default(null),
        /** The workspace repository to read; the worker must have a folder of it. */
        repositoryId: RepositoryId,
    }),
    z.object({
        kind: z.literal(TestRunKind.enum.exportSkill),
        workerId: WorkerId,
        projectId: z.null().default(null),
        repositoryId: RepositoryId,
        export: ExportSkillSpec,
    }),
    z.object({
        /** Indexes `~/.claude/skills` on the worker's machine; the worker must have opted in. */
        kind: z.literal(TestRunKind.enum.scanGlobal),
        workerId: WorkerId,
        projectId: z.null().default(null),
    }),
    z.object({
        /**
         * Reads a Repo skill's folder from the main branch (the worker must have a folder of
         * the repository) or a Global skill's on its own worker.
         */
        kind: z.literal(TestRunKind.enum.readSkill),
        workerId: WorkerId,
        projectId: z.null().default(null),
        target: ReadSkillTarget,
    }),
    z.object({
        /**
         * Writes (or removes) a skill, an agent or an instruction in a repository on its
         * branch `landed/<kind>-<name>`, pushes that branch and opens or updates its pull
         * request (item-location.schema.ts). For an Owner or an Admin.
         */
        kind: z.literal(TestRunKind.enum.writeRepo),
        workerId: WorkerId,
        projectId: z.null().default(null),
        repositoryId: RepositoryId,
        write: WriteRepoSpec,
    }),
    z.object({
        /** Reads the state of the pull requests of Landed's branches in a repository. */
        kind: z.literal(TestRunKind.enum.prStatus),
        workerId: WorkerId,
        projectId: z.null().default(null),
        repositoryId: RepositoryId,
        prStatus: PrStatusSpec,
    }),
    z.object({
        /**
         * Writes (or removes) a skill, an agent or `CLAUDE.md` in `~/.claude` on the worker's
         * own machine, atomically (a temporary folder, then a rename). For an Owner or an
         * Admin, on a worker that shows its machine's items; the web app asks the person to
         * confirm the worker and the path first.
         */
        kind: z.literal(TestRunKind.enum.writeGlobal),
        workerId: WorkerId,
        projectId: z.null().default(null),
        write: WriteItemSpec,
    }),
    z.object({
        /**
         * Reads one agent or instruction file live: a repository's main branch (or a
         * `landed/*` branch) on a worker with a folder of it, or `~/.claude` on its machine.
         */
        kind: z.literal(TestRunKind.enum.readItem),
        workerId: WorkerId,
        projectId: z.null().default(null),
        target: ReadItemTarget,
    }),
    z.object({
        /**
         * Removes a ticket's folder and its worktrees on the worker that holds it; the branch
         * stays. Queued only through the ticket's worktree endpoint or by Landed's clean-up,
         * never through `POST …/test-runs`.
         */
        kind: z.literal(TestRunKind.enum.removeWorktree),
        workerId: WorkerId,
        projectId: z.null().default(null),
        ticketId: TicketId,
        /** The ticket's branch, `landed/WEB-12`: the worker finds its folder from it. */
        branch: z.string().min(1).max(300),
    }),
    z.object({
        /**
         * Opens a folder on the worker's machine in an app (VS Code, Cursor, a terminal, the
         * file manager). The worker opens only a path inside its `<landed home>` or one of its
         * repository folders.
         */
        kind: z.literal(TestRunKind.enum.openFolder),
        workerId: WorkerId,
        projectId: z.null().default(null),
        open: OpenFolderSpec,
    }),
]);
export type CreateTestRunInput = z.infer<typeof CreateTestRunInput>;

/** One task of a skill's pick test: whether the agent called the Skill tool with the skill. */
export const SkillPick = z.object({
    task: z.string(),
    picked: z.boolean(),
    costUsd: z.number().min(0).nullable(),
});
export type SkillPick = z.infer<typeof SkillPick>;

/** One tool of an MCP server, as it lists it. */
export const McpToolInfo = z.object({
    name: z.string(),
    description: z.string(),
    inputSchema: z.record(z.string(), z.json()),
    /** What the server says about it (read-only, destructive…); null when it says nothing. */
    annotations: McpToolAnnotations.nullable().default(null),
});
export type McpToolInfo = z.infer<typeof McpToolInfo>;

/**
 * How a folder dialog ended: a folder `picked`; `cancelled` by the person (or by Landed);
 * `noDisplay` when the worker has no screen or no dialog program to show it with; `timedOut`
 * after `PICK_FOLDER_TIMEOUT_SECONDS` without an answer.
 */
export const FolderPickOutcome = z.enum(['picked', 'cancelled', 'noDisplay', 'timedOut']);
export type FolderPickOutcome = z.infer<typeof FolderPickOutcome>;

/** A folder the person picked, as the worker found it. */
export const PickedFolder = z.object({
    /** Its absolute path on the worker, without a trailing separator. */
    path: z.string().min(1),
    /** Its last name (`payments-api`). */
    name: z.string(),
    /** Whether it is the root of a Git repository. */
    gitRepo: z.boolean(),
    /**
     * When it is inside a Git repository but not its root: the repository's root, to offer
     * instead. Null otherwise.
     */
    repoRoot: z.string().nullable(),
    /**
     * The repository's main branch: `origin/HEAD`'s branch when set, else `main` or `master`
     * when there, else the current branch. Null outside a repository.
     */
    mainBranch: z.string().nullable(),
    /** Its `origin` remote's URL without any user or password in it; null without one. */
    remoteUrl: z.string().nullable().default(null),
});
export type PickedFolder = z.infer<typeof PickedFolder>;

/** What a "Choose folder" ended with: the folder only when one was picked. */
export const FolderPick = z.object({
    outcome: FolderPickOutcome,
    folder: PickedFolder.nullable(),
});
export type FolderPick = z.infer<typeof FolderPick>;

/** The output a test run's job finishes with. */
export const TEST_RUN_DONE_OUTPUT = 'done';

/** One test run, as the web app polls it. */
export const TestRun = z.object({
    id: TestRunId,
    kind: TestRunKind,
    state: TestRunState,
    workerId: WorkerId,
    projectId: ProjectId.nullable(),
    createdAt: z.iso.datetime(),
    startedAt: z.iso.datetime().nullable(),
    finishedAt: z.iso.datetime().nullable(),
    /** From when the worker picked it up to when it was over, in milliseconds. */
    durationMs: z.number().int().min(0).nullable(),
    statusLine: z.string().nullable(),
    /** The last lines of its log. */
    logTail: z.array(z.string()),
    /** Blocks and agents: the output it finished with, and its fields. */
    output: z.string().nullable(),
    data: OutputData.nullable(),
    error: z.string().nullable(),
    /** Agents: what it cost, its turns and what happened inside (milestones, checks). */
    costUsd: z.number().min(0).nullable(),
    turns: z.number().int().min(0).nullable(),
    events: z.array(RunEvent),
    /** Skill pick tests: each task, picked or not. */
    picks: z.array(SkillPick).nullable(),
    /** Tool lists: the server's tools. */
    tools: z.array(McpToolInfo).nullable(),
    /** Folder dialogs: what the person picked. */
    folderPick: FolderPick.nullable().default(null),
});
export type TestRun = z.infer<typeof TestRun>;

/**
 * The codes the test-run endpoints answer with besides the shared ones: `TestRunNotFound`
 * (404); `WorkerNotFound` (404) for a worker of another workspace; `WorkerOffline` (422) for a
 * worker that is not online; `ProjectNotFound` (404).
 */
export const TestRunErrorCode = z.enum([
    'TestRunNotFound',
    'WorkerOffline',
    /** A repository the test needs has no folder on the worker picked (422). */
    'RepositoryNotOnWorker',
    /** Saving a skill to a repository is for an Owner or an Admin (403). */
    'NotAllowedToUseRepository',
    /** A worker that does not show its machine's own skills was asked to read them (422). */
    'GlobalSkillsNotShown',
]);
export type TestRunErrorCode = z.infer<typeof TestRunErrorCode>;
