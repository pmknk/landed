import type { Clock, IdGenerator } from '@landed/kernel';
import {
    blockToolNames,
    milestoneToolName,
    JobKind,
    TEST_RUN_DONE_OUTPUT,
    TestRunKind,
    type Block,
    type CreateTestRunInput,
    type JobProject,
    type TestRun as TestRunView,
    type WorkerJob,
    writeModelOf,
} from '@landed/contracts';
import { Job } from '../../domain/job/job.aggregate';
import type { Library } from '../../domain/ports/library';
import type { People } from '../../domain/ports/people';
import type { Projects } from '../../domain/ports/projects';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import type { Workers } from '../../domain/ports/workers';
import { TestRunNotFound, WorkerOffline } from '../../domain/run.errors';
import { TestRun } from '../../domain/test-run/test-run.aggregate';
import { memberOf } from '../access/run-access';
import { testRunViewOf } from './test-run-view';

/** The ticket a test run's job names: none really, so the agent's prompt reads plainly. */
const TEST_TICKET_KEY = 'TEST';

/** The branch an agent's test run works on, in a throwaway worktree. */
export const testBranchOf = (testRunId: string): string => `landed/test-${testRunId.slice(0, 8)}`;

/**
 * Any member runs a test on a worker of the workspace that is online: a block with inputs, an
 * agent with a task, a skill's pick test, an MCP server's tool list, or the worker's folder
 * dialog ("Choose folder"), or "Help me write" on a text field. It runs in a temporary
 * folder, or in a throwaway worktree of the project chosen (a help that reads the code: in the
 * project's primary repository folder, read only), and never on a ticket's branch. A worker
 * that is not online is refused with `WorkerOffline`.
 */
export class CreateTestRun {
    constructor(
        private readonly deps: {
            transaction: RunTransaction;
            people: People;
            projects: Projects;
            workers: Workers;
            library: Library;
            clock: Clock;
            ids: IdGenerator;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        request: CreateTestRunInput;
    }): Promise<TestRunView> {
        const member = await memberOf(this.deps.people, input, () => new TestRunNotFound());
        const request = input.request;
        const online = await this.deps.workers.isOnline(
            input.userId,
            input.workspaceId,
            request.workerId,
        );
        if (!online) throw new WorkerOffline();
        const project =
            request.projectId === null
                ? null
                : await this.deps.projects.get(input.userId, input.workspaceId, request.projectId);
        const testRunId = this.deps.ids.next();
        const jobId = this.deps.ids.next();
        const now = this.deps.clock.now();
        const payload = await this.payloadOf(input, request, {
            testRunId,
            jobId,
            now,
            project:
                project === null ||
                (request.kind === TestRunKind.enum.write && !request.write.readCode)
                    ? null
                    : {
                          id: project.id,
                          repositories: project.repositories.map((repository) => ({
                              ...repository,
                          })),
                      },
        });
        const testRun = TestRun.queue({
            id: testRunId,
            workspaceId: input.workspaceId,
            createdBy: member.userId,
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
            branch: testBranchOf(at.testRunId),
            attempt: 1,
            agent: null,
            block: null,
            repositories: null,
            runIn: null,
            push: null,
            ciPoll: null,
        };
        const testRun = {
            id: at.testRunId,
            folder:
                request.kind === TestRunKind.enum.pickFolder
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
                    repositories: request.repositories === null ? null : [...request.repositories],
                    inputs: {},
                    agent: {
                        agent: {
                            ...request.agent,
                            id: at.testRunId,
                            template: null,
                            version: 1,
                            createdAt: stamp,
                            updatedAt: stamp,
                        },
                        skills: contents.skills.filter(({ id }) =>
                            request.agent.skillIds.includes(id),
                        ),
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
                        limits: {
                            maxTurns: request.agent.maxTurns,
                            maxSpendUsd: request.agent.maxSpendUsd,
                        },
                        milestones: request.agent.milestones.map((milestone) => ({
                            toolName: milestoneToolName(milestone.key),
                            milestone,
                        })),
                        // Rules and checks need a ticket to act on; a test shows the answer.
                        rules: [],
                        checks: [],
                        checkTries: request.agent.checkTries,
                        resumeSessionId: null,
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
