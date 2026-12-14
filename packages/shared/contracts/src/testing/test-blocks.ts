import {
    PipelineNodeKind,
    type AgentNode,
    type PipelinePosition,
} from '../pipeline/pipeline.schema';
import {
    TESTS_FAILED_OUTPUT,
    TESTS_FAILURES_FIELD,
    TESTS_PASSED_OUTPUT,
    TESTS_SUMMARY_FIELD,
    type TestRunSettings,
} from './test-tools';

// The pipeline editor's two test presets: agent blocks with a tests permission. "Write tests"
// (write: the QA agent writes or updates tests as drafts of the ticket, exploring the app on an
// environment, and runs each new one once); "Run tests" (run: it picks the related tests, runs
// them and reports; the worker sets the step's output from the results, and "Failed" loops back
// with the failures).

/** The default number of times a failed Run tests step may loop back before a person decides. */
export const DEFAULT_TEST_LOOPS = 3;

/** A Run tests block's settings when it is added. */
export const DEFAULT_TEST_RUN_SETTINGS: TestRunSettings = {
    environment: null,
    selection: 'relatedSmoke',
    tags: [],
    maxTests: 30,
    maxCostUsd: 5,
    maxMinutes: 30,
};

const agentBase = (
    id: string,
    position: PipelinePosition,
    title: string,
    agentId: string | null,
): Omit<AgentNode, 'instructions' | 'outputs' | 'tests' | 'inputs'> => ({
    id,
    kind: PipelineNodeKind.enum.agent,
    position,
    title,
    agentId,
    repoAgent: null,
    machineAgent: null,
    lastRunNotes: false,
    extraTools: [],
    milestones: [],
    rules: [],
    checks: [],
    repositories: null,
    repos: null,
    memories: [],
    canSaveMemories: false,
    maySplit: false,
    mayUpdateTicket: false,
});

/** A new "Write tests" block. */
export function newWriteTestsNode(
    id: string,
    position: PipelinePosition,
    title = 'Write tests',
    agentId: string | null = null,
): AgentNode {
    return {
        ...agentBase(id, position, title, agentId),
        instructions:
            "Write or update Landed tests for this ticket's change: plain-language steps and expected results with evidence types. Explore the app on the test environment in the browser first, reuse what tests exist, and run each new test once to confirm it can be executed.",
        inputs: ['@Ticket.title', '@Ticket.description'],
        tests: { access: 'write', run: null, writes: true },
        outputs: [
            {
                key: 'done',
                label: 'Done',
                fields: [{ name: 'summary', description: 'The tests written or changed, by id.' }],
            },
        ],
    };
}

/** A new "Run tests" block: its output is set from the reported results. */
export function newRunTestsNode(
    id: string,
    position: PipelinePosition,
    title = 'Run tests',
    agentId: string | null = null,
): AgentNode {
    return {
        ...agentBase(id, position, title, agentId),
        instructions:
            "Run the tests related to this ticket's change on the test environment and report every result.",
        inputs: ['@Ticket.title'],
        lastRunNotes: true,
        tests: { access: 'run', run: { ...DEFAULT_TEST_RUN_SETTINGS }, writes: false },
        outputs: [
            {
                key: TESTS_PASSED_OUTPUT,
                label: 'Passed',
                fields: [{ name: TESTS_SUMMARY_FIELD, description: 'What ran and passed.' }],
            },
            {
                key: TESTS_FAILED_OUTPUT,
                label: 'Failed',
                fields: [
                    { name: TESTS_SUMMARY_FIELD, description: 'What ran.' },
                    {
                        name: TESTS_FAILURES_FIELD,
                        description: 'The failed tests with their evidence.',
                    },
                ],
            },
        ],
    };
}
