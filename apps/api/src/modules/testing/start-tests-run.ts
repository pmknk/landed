import { Injectable } from '@nestjs/common';
import {
    AgentSettings,
    TestRunKind,
    type StartTestsRunInput,
    type TestRun,
} from '@landed/contracts';
import { GetAgent } from '@landed/library';
import { CreateTestRun } from '@landed/run';

/**
 * The library's "Run" menu: the picked tests on an environment, run by an agent (the QA agent)
 * on a worker as an agent test run with the tests permission `run` (no ticket; its results show
 * on the tests). The agent's settings come from the library; the run follows test runs' rules
 * (any member, an online worker, a safety cap on turns and spend).
 */
@Injectable()
export class StartTestsRun {
    constructor(
        private readonly getAgent: GetAgent,
        private readonly createTestRun: CreateTestRun,
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        input: StartTestsRunInput;
    }): Promise<TestRun> {
        const agent = await this.getAgent.execute({
            userId: input.userId,
            workspaceId: input.workspaceId,
            agentId: input.input.agentId,
        });
        const keys = input.input.testKeys;
        return this.createTestRun.execute({
            userId: input.userId,
            workspaceId: input.workspaceId,
            request: {
                kind: TestRunKind.enum.agent,
                workerId: input.input.workerId,
                projectId: input.input.projectId,
                agent: AgentSettings.parse(agent),
                task: `Run these tests on the environment ${input.input.environment} and report every result with report_test_results: ${keys.join(', ')}.`,
                repositories: input.input.projectId === null ? null : [],
                tests: {
                    access: 'run',
                    run: {
                        environment: input.input.environment,
                        selection: 'full',
                        tags: [],
                        maxTests: keys.length,
                        maxCostUsd: null,
                        maxMinutes: null,
                    },
                    writes: false,
                    selected: [...keys],
                },
            },
        });
    }
}
