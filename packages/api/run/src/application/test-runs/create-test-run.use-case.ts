import type { Clock, IdGenerator } from '@landed/kernel';
import {
    blockToolNames,
    milestoneToolName,
    testRunLimitsOf,
    JobKind,
    TEST_RUN_DONE_OUTPUT,
    TestRunKind,
    type Block,
    type CreateTestRunInput,
    type JobProject,
    type JobRepository,
    type TestRun as TestRunView,
    type WorkerJob,
    writeModelOf,
} from '@landed/contracts';
import { Job } from '../../domain/job/job.aggregate';
import type { Library } from '../../domain/ports/library';
import type { People } from '../../domain/ports/people';
import type { Projects, RunProject } from '../../domain/ports/projects';
import type { Repositories } from '../../domain/ports/repositories';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import type { Workers } from '../../domain/ports/workers';
import {
    GlobalSkillsNotShown,
    NotAllowedToAllowAllCommands,
    NotAllowedToUseRepository,
    RepositoryNotOnWorker,
    TestRunNotFound,
    WorkerOffline,
} from '../../domain/run.errors';
import { agentInstructionsOf, agentMcpServersOf, agentSkillsOf } from '../engine/job-payload';
import type { McpServerTests } from '../../domain/ports/mcp-server-tests';
import { TestRun } from '../../domain/test-run/test-run.aggregate';
import { memberOf } from '../access/run-access';
import { testRunViewOf } from './test-run-view';

/** The ticket a test run's job names: none really, so the agent's prompt reads plainly. */
const TEST_TICKET_KEY = 'TEST';

/** The branch an agent's test run works on, in a throwaway worktree. */
export const testBranchOf = (testRunId: string): string => `landed/test-${testRunId.slice(0, 8)}`;

/** The repository a repository job works in, by id: a scan, an export, a Repo skill's read. */
function repositoryIdOf(request: CreateTestRunInput): string | null {
    switch (request.kind) {
        case TestRunKind.enum.scanRepo:
        case TestRunKind.enum.exportSkill:
        case TestRunKind.enum.writeRepo:
        case TestRunKind.enum.prStatus:
            return request.repositoryId;
        case TestRunKind.enum.readSkill:
        case TestRunKind.enum.readItem:
            return request.target.location === 'repo' ? request.target.repositoryId : null;
        default:
            return null;
    }
}

/** The repositories a test needs, by key, the first one primary. */
export function testRepoKeysOf(request: CreateTestRunInput, project: RunProject): string[] {
    switch (request.kind) {
        case TestRunKind.enum.agent:
            return [...(request.repositories ?? project.defaultRepos)];
        case TestRunKind.enum.block:
            return request.block.kind === 'script' ? project.defaultRepos.slice(0, 1) : [];
        case TestRunKind.enum.write:
            return request.write.readCode ? project.defaultRepos.slice(0, 1) : [];
        default:
            return [];
    }
}

/**
 * Any member runs a test on a worker of the workspace that is online: a block with inputs, an
 * agent with a task, a skill's pick test, an MCP server's tool list, or the worker's folder
 * dialog ("Choose folder"), or "Help me write" on a text field. It runs in a temporary
 * folder, or in throwaway worktrees of the repositories it needs in the project chosen (an
 * agent: those picked, or the project's defaults; a script, and a help that reads the code: the
 * project's primary one, read only for a help), and never on a ticket's branch. A worker that
 * is not online is refused with `WorkerOffline`; one without a folder of a repository the test
 * needs with `RepositoryNotOnWorker`. Reading skills (`scanRepo`, `scanGlobal`, `readSkill`)
 * is for any member; saving one to a repository (`exportSkill`) or changing an item there
 * through its branch (`writeRepo`) only for an Owner or an Admin (`NotAllowedToUseRepository`),
 * and so is testing an agent that may run every command (`NotAllowedToAllowAllCommands`). A machine's own skills are read only on a worker that opted
 * in (`GlobalSkillsNotShown`).
 */
export class CreateTestRun {
    constructor(
        private readonly deps: {
            transaction: RunTransaction;
            people: People;
            projects: Projects;
            workers: Workers;
            repositories: Repositories;
            library: Library;
            clock: Clock;
            ids: IdGenerator;
            mcpServerTests?: McpServerTests;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        request: CreateTestRunInput;
    }): Promise<TestRunView> {
        const member = await memberOf(this.deps.people, input, () => new TestRunNotFound());
        let request = input.request;
        // "Test connection" of a library MCP server: its stored settings, for an Owner or an
        // Admin only (it starts the server's command on the worker).
        if (request.kind === TestRunKind.enum.listTools && request.mcpServerId !== null) {
            if (this.deps.mcpServerTests === undefined) throw new TestRunNotFound();
            const server = await this.deps.mcpServerTests.serverForTest(
                input.userId,
                input.workspaceId,
                request.mcpServerId,
            );
            request = { ...request, server };
        }
        // A ticket's folder is removed through its ticket (or by Landed), never directly.
        if (request.kind === TestRunKind.enum.removeWorktree) throw new TestRunNotFound();
        if (
            (request.kind === TestRunKind.enum.exportSkill ||
                request.kind === TestRunKind.enum.writeRepo ||
                request.kind === TestRunKind.enum.writeGlobal) &&
            !(await this.deps.people.isOwnerOrAdmin(input.userId, input.workspaceId))
        ) {
            throw new NotAllowedToUseRepository();
        }
        // A test of settings that may run every command: only who may turn that on.
        if (
            request.kind === TestRunKind.enum.agent &&
            request.agent.commandsMode === 'all' &&
            !(await this.deps.people.isOwnerOrAdmin(input.userId, input.workspaceId))
        ) {
            throw new NotAllowedToAllowAllCommands();
        }
        const online = await this.deps.workers.isOnline(
            input.userId,
            input.workspaceId,
            request.workerId,
        );
        if (!online) throw new WorkerOffline();
        return this.queue({ workspaceId: input.workspaceId, createdBy: member.userId, request });
    }

    /**
     * Queues the test run's job for its worker, with no member's check: for Landed's own scans
     * (a refresh of the skill index, a worker's hello) and after `execute`'s checks.
     */
    async queue(input: {
        workspaceId: string;
        createdBy: string;
        request: CreateTestRunInput;
    }): Promise<TestRunView> {
        const request = input.request;
        if (
            request.kind === TestRunKind.enum.scanGlobal ||
            request.kind === TestRunKind.enum.writeGlobal ||
            ((request.kind === TestRunKind.enum.readSkill ||
                request.kind === TestRunKind.enum.readItem) &&
                request.target.location === 'global')
        ) {
            const worker = (await this.deps.workers.list(input.workspaceId)).find(
                ({ id }) => id === request.workerId,
            );
            if (worker === undefined || !worker.showGlobalSkills) throw new GlobalSkillsNotShown();
            const target =
                request.kind === TestRunKind.enum.readSkill ||
                request.kind === TestRunKind.enum.readItem
                    ? request.target
                    : null;
            if (target?.location === 'global' && target.workerId !== worker.id) {
                throw new GlobalSkillsNotShown();
            }
        }
        const project =
            request.projectId === null
                ? null
                : await this.deps.projects.get(
                      input.createdBy,
                      input.workspaceId,
                      request.projectId,
                  );
        const testRunId = this.deps.ids.next();
        const jobId = this.deps.ids.next();
        const now = this.deps.clock.now();
        const repositories =
            project === null
                ? []
                : await this.reposOn(
                      input.workspaceId,
                      request.workerId,
                      testRepoKeysOf(request, project),
                  );
        const repositoryId = repositoryIdOf(request);
        const repoOfJob =
            repositoryId === null
                ? null
                : await this.repoById(input.workspaceId, request.workerId, repositoryId);
        const payload = await this.payloadOf(
            { userId: input.createdBy, workspaceId: input.workspaceId },
            request,
            {
                testRunId,
                jobId,
                now,
                project:
                    repoOfJob !== null
                        ? { id: null, repositories: [repoOfJob] }
                        : project === null || repositories.length === 0
                          ? null
                          : { id: project.id, repositories },
            },
        );
        const testRun = TestRun.queue({
            id: testRunId,
            workspaceId: input.workspaceId,
            createdBy: input.createdBy,
            kind: request.kind,
            workerId: request.workerId,
            projectId: request.projectId,
            jobId,
            request,
            createdAt: now,
        });
        const job = Job.queue({
            id: jobId,
            workspaceId: input.workspaceId,
            ticketId: testRunId,
            workerId: request.workerId,
            runId: testRunId,
            payload,
            now,
        });
        await this.deps.transaction.runLocked(`test:${testRunId}`, async (scope) => {
            await scope.testRuns.add(testRun);
            await scope.jobs.add(job);
        });
        return testRunViewOf(testRun, job);
    }

    /** One repository by id with its folder on the worker, for a scan or an export. */
    private async repoById(
        workspaceId: string,
        workerId: string,
        repositoryId: string,
    ): Promise<JobRepository> {
        const all = await this.deps.repositories.list(workspaceId);
        const repository = all.find((one) => one.id === repositoryId);
        const folder = repository?.locations.find((one) => one.workerId === workerId)?.folder;
        if (repository === undefined || folder === undefined) throw new RepositoryNotOnWorker();
        return {
            key: repository.key,
            name: repository.name,
            folder,
            mainBranch: repository.mainBranch,
            primary: true,
            remoteUrl: repository.remoteUrl,
            useMcpJson: repository.useMcpJson,
        };
    }

    /** The worker's repository folders: where an `openFolder` job may open a folder. */
    private async foldersOn(workspaceId: string, workerId: string): Promise<string[]> {
        const all = await this.deps.repositories.list(workspaceId);
        return all.flatMap((repository) =>
            repository.locations
                .filter((location) => location.workerId === workerId)
                .map(({ folder }) => folder),
        );
    }

    /** The repositories by key with their folders on the worker, the first one primary. */
    private async reposOn(
        workspaceId: string,
        workerId: string,
        keys: readonly string[],
    ): Promise<JobRepository[]> {
        if (keys.length === 0) return [];
        const all = await this.deps.repositories.list(workspaceId);
        return keys.map((key, index) => {
            const repository = all.find((one) => one.key === key);
            const folder = repository?.locations.find((one) => one.workerId === workerId)?.folder;
            if (repository === undefined || folder === undefined) throw new RepositoryNotOnWorker();
            return {
                key,
                name: repository.name,
                folder,
                mainBranch: repository.mainBranch,
                primary: index === 0,
                remoteUrl: repository.remoteUrl,
                useMcpJson: repository.useMcpJson,
            };
        });
    }

    /**
     * The job the worker gets: a block, an agent, a skill's pick test, a tool list or a folder
     * dialog.
     */
    private async payloadOf(
        input: { userId: string; workspaceId: string },
        request: CreateTestRunInput,
        at: { testRunId: string; jobId: string; now: Date; project: JobProject | null },
    ): Promise<WorkerJob> {
        const stamp = at.now.toISOString();
        const common = {
            id: at.jobId,
            ticket: {
                id: at.testRunId,
                key: TEST_TICKET_KEY,
                title: 'Test run',
                description: request.kind === TestRunKind.enum.agent ? request.task : '',
            },
            project: at.project,
            // The job is for the worker picked, with its folders filled in already.
            needs: { repos: [], secrets: [], github: null },
            branch: testBranchOf(at.testRunId),
            attempt: 1,
            agent: null,
            block: null,
            runIn: null,
            push: null,
            ciPoll: null,
            branchFrom: null,
            mergeSubTickets: null,
            chat: null,
        };
        const testRun = {
            id: at.testRunId,
            folder:
                request.kind === TestRunKind.enum.pickFolder ||
                request.kind === TestRunKind.enum.scanRepo ||
                request.kind === TestRunKind.enum.exportSkill ||
                request.kind === TestRunKind.enum.scanGlobal ||
                request.kind === TestRunKind.enum.readSkill ||
                request.kind === TestRunKind.enum.writeRepo ||
                request.kind === TestRunKind.enum.prStatus ||
                request.kind === TestRunKind.enum.writeGlobal ||
                request.kind === TestRunKind.enum.readItem ||
                request.kind === TestRunKind.enum.removeWorktree ||
                request.kind === TestRunKind.enum.openFolder
                    ? ('none' as const)
                    : at.project === null
                      ? ('temp' as const)
                      : request.kind === TestRunKind.enum.write
                        ? ('repo' as const)
                        : ('project' as const),
            skill: null,
            tasks: [],
            server: null,
            write: null,
            exportSkill: null,
            readSkill: null,
            writeRepo: null,
            prStatus: null,
            writeGlobal: null,
            readItem: null,
            openFolder: null,
        };
        switch (request.kind) {
            case TestRunKind.enum.block: {
                const block: Block = {
                    ...request.block,
                    id: at.testRunId,
                    version: 1,
                    createdAt: stamp,
                    updatedAt: stamp,
                };
                return {
                    ...common,
                    kind: request.block.kind,
                    node: { id: 'test', title: request.block.name },
                    inputs: { ...request.inputs },
                    block,
                    testRun,
                };
            }
            case TestRunKind.enum.agent: {
                const contents = await this.deps.library.contentsOf(
                    input.userId,
                    input.workspaceId,
                );
                const tools = request.agent.tools
                    .map((id) => contents.blocks.find((block) => block.id === id))
                    .filter((block): block is Block => block !== undefined);
                const toolNames = blockToolNames(tools);
                return {
                    ...common,
                    kind: JobKind.enum.agent,
                    node: { id: 'test', title: request.agent.name },
                    inputs: {},
                    agent: {
                        repoAgent: null,
                        machineAgent: null,
                        agent: {
                            ...request.agent,
                            id: at.testRunId,
                            template: null,
                            version: 1,
                            createdAt: stamp,
                            updatedAt: stamp,
                            commandsAllowedBy: null,
                            commandsAllowedAt: null,
                        },
                        ...agentSkillsOf(request.agent, contents),
                        ...agentInstructionsOf(request.agent, contents),
                        ...agentMcpServersOf(request.agent, contents).parts,
                        tools: tools.map((block, index) => ({
                            toolName: toolNames[index] ?? '',
                            block,
                        })),
                        task: request.task,
                        outputs: [
                            {
                                key: TEST_RUN_DONE_OUTPUT,
                                label: 'Done',
                                fields: [{ name: 'summary', description: 'What you did.' }],
                            },
                        ],
                        lastRunNotes: null,
                        // "No limit" on turns or spend is a safety cap in a test run.
                        limits: testRunLimitsOf(request.agent),
                        milestones: request.agent.milestones.map((milestone) => ({
                            toolName: milestoneToolName(milestone.key),
                            milestone,
                        })),
                        // Rules and checks need a ticket to act on; a test shows the answer.
                        rules: [],
                        checks: [],
                        checkTries: request.agent.checkTries,
                        resumeSessionId: null,
                        memory: { alwaysReads: [], canSave: false },
                        feedback: null,
                        split: null,
                        updateTicket: false,
                        restart: null,
                        tests: request.tests,
                        testFailures: null,
                    },
                    testRun,
                };
            }
            case TestRunKind.enum.skillPick:
                return {
                    ...common,
                    kind: JobKind.enum.skillPick,
                    node: { id: 'test', title: request.skill.name },
                    inputs: {},
                    testRun: { ...testRun, skill: request.skill, tasks: [...request.tasks] },
                };
            case TestRunKind.enum.listTools:
                return {
                    ...common,
                    kind: JobKind.enum.listTools,
                    node: { id: 'test', title: request.server.name },
                    inputs: {},
                    testRun: { ...testRun, server: request.server },
                };
            case TestRunKind.enum.write:
                return {
                    ...common,
                    kind: JobKind.enum.write,
                    node: { id: 'test', title: 'Help me write' },
                    inputs: {},
                    testRun: {
                        ...testRun,
                        write: { ...request.write, model: writeModelOf(request.write.field) },
                    },
                };
            case TestRunKind.enum.scanRepo:
                return {
                    ...common,
                    kind: JobKind.enum.scanRepo,
                    node: { id: 'test', title: 'Read skills from the repository' },
                    inputs: {},
                    testRun,
                };
            case TestRunKind.enum.exportSkill:
                return {
                    ...common,
                    kind: JobKind.enum.exportSkill,
                    node: { id: 'test', title: 'Save a skill to the repository' },
                    inputs: {},
                    // The export's folder and branch: `landed/skill-<folder>`, not a test branch.
                    testRun: { ...testRun, exportSkill: request.export },
                };
            case TestRunKind.enum.scanGlobal:
                return {
                    ...common,
                    kind: JobKind.enum.scanGlobal,
                    node: { id: 'test', title: "Read this machine's skills" },
                    inputs: {},
                    testRun,
                };
            case TestRunKind.enum.readSkill:
                return {
                    ...common,
                    kind: JobKind.enum.readSkill,
                    node: { id: 'test', title: `Read the skill ${request.target.folder}` },
                    inputs: {},
                    testRun: { ...testRun, readSkill: request.target },
                };
            case TestRunKind.enum.writeRepo:
                return {
                    ...common,
                    kind: JobKind.enum.writeRepo,
                    node: { id: 'test', title: request.write.title },
                    inputs: {},
                    // Its branch is the item's `landed/<kind>-<name>`, not a test branch.
                    testRun: { ...testRun, writeRepo: request.write },
                };
            case TestRunKind.enum.prStatus:
                return {
                    ...common,
                    kind: JobKind.enum.prStatus,
                    node: { id: 'test', title: 'Read pull requests' },
                    inputs: {},
                    testRun: { ...testRun, prStatus: request.prStatus },
                };
            case TestRunKind.enum.readItem:
                return {
                    ...common,
                    kind: JobKind.enum.readItem,
                    node: { id: 'test', title: `Read ${request.target.item.name}` },
                    inputs: {},
                    testRun: { ...testRun, readItem: request.target },
                };
            case TestRunKind.enum.writeGlobal:
                return {
                    ...common,
                    kind: JobKind.enum.writeGlobal,
                    node: { id: 'test', title: `Write ~/.claude: ${request.write.item.name}` },
                    inputs: {},
                    testRun: { ...testRun, writeGlobal: request.write },
                };
            case TestRunKind.enum.removeWorktree:
                return {
                    ...common,
                    kind: JobKind.enum.removeWorktree,
                    // The worker finds the ticket's folder from its branch.
                    branch: request.branch,
                    node: { id: 'test', title: `Remove the folder of ${request.branch}` },
                    inputs: {},
                    testRun,
                };
            case TestRunKind.enum.openFolder:
                return {
                    ...common,
                    kind: JobKind.enum.openFolder,
                    node: { id: 'test', title: `Open ${request.open.path}` },
                    inputs: {},
                    testRun: {
                        ...testRun,
                        openFolder: {
                            ...request.open,
                            allowedRoots: await this.foldersOn(input.workspaceId, request.workerId),
                        },
                    },
                };
            case TestRunKind.enum.pickFolder:
                return {
                    ...common,
                    kind: JobKind.enum.pickFolder,
                    node: { id: 'test', title: 'Choose folder' },
                    inputs: {},
                    testRun,
                };
        }
    }
}
