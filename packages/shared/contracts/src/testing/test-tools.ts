import { z } from 'zod';
import { TOOLS_SERVER } from '../library/claude-command';
import {
    MAX_TEST_MARKDOWN_LENGTH,
    MAX_TEST_SCRIPT_LENGTH,
    TestEvidenceType,
    TestResultStatus,
    TestRunMode,
    TestVerdict,
} from './test-case.schema';

// The Landed tools agents get for tests (`landed mcp-tools`, served by the worker, answered by
// `POST /api/worker-api/jobs/:jobId/tests/:tool`). A block's tests permission says which:
//
// - `none`: no test tools.
// - `read`: list_tests, get_test, list_environments, get_environment. "Write code" blocks have
//   it, so a coder can read what will be checked but never change a test (no cheating).
// - `run`: read + check_data_hook, report_test_results, save_test_script ("Run tests").
// - `write`: run + create_test, update_test ("Write tests"). Inside a ticket a new test is a
//   draft of the ticket and a change of an existing one a pending revision.
//
// Ask AI gets `read`; a chat with an agent `run`. The API checks the job's permission again on
// every call; a refusal is an error text the agent reads.

export const TestsAccess = z.enum(['none', 'read', 'write', 'run']);
export type TestsAccess = z.infer<typeof TestsAccess>;

export const TestToolName = z.enum([
    'list_tests',
    'get_test',
    'list_environments',
    'get_environment',
    'check_data_hook',
    'report_test_results',
    'save_test_script',
    'create_test',
    'update_test',
]);
export type TestToolName = z.infer<typeof TestToolName>;

const READ_TOOLS: readonly TestToolName[] = [
    'list_tests',
    'get_test',
    'list_environments',
    'get_environment',
];
const RUN_TOOLS: readonly TestToolName[] = [
    ...READ_TOOLS,
    'check_data_hook',
    'report_test_results',
    'save_test_script',
];
const WRITE_TOOLS: readonly TestToolName[] = [...RUN_TOOLS, 'create_test', 'update_test'];

/** The test tools a permission gives, by their MCP names. */
export function testToolsOf(access: TestsAccess): readonly TestToolName[] {
    switch (access) {
        case 'none':
            return [];
        case 'read':
            return READ_TOOLS;
        case 'run':
            return RUN_TOOLS;
        case 'write':
            return WRITE_TOOLS;
    }
}

/** A test tool's name as `claude` knows it. */
export const testToolName = (name: TestToolName): string => `mcp__${TOOLS_SERVER}__${name}`;

/** The test tools a permission does NOT give, by `claude` name: refused outright (`--disallowedTools`). */
export function deniedTestToolNames(access: TestsAccess): string[] {
    const given = new Set(testToolsOf(access));
    return TestToolName.options.filter((name) => !given.has(name)).map(testToolName);
}

/** Which tests a Run tests block picks. */
export const TestSelection = z.enum(['related', 'relatedSmoke', 'full', 'tags']);
export type TestSelection = z.infer<typeof TestSelection>;

/** The settings of a "Run tests" block. */
export const TestRunSettings = z.object({
    /** A test-environment skill by name; null: ask a person which. */
    environment: z.string().trim().max(100).nullable(),
    selection: TestSelection,
    /** For `tags`: the tags whose tests run. */
    tags: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
    maxTests: z.number().int().positive().max(500).nullable().default(null),
    maxCostUsd: z.number().positive().max(1000).nullable().default(null),
    maxMinutes: z.number().int().positive().max(600).nullable().default(null),
});
export type TestRunSettings = z.infer<typeof TestRunSettings>;

/** An agent block's tests: its permission and, for a Run tests block, what it runs. */
export const AgentNodeTests = z.object({
    access: TestsAccess,
    /** Set on a "Run tests" block: its step's verdict comes from the reported results. */
    run: TestRunSettings.nullable().default(null),
    /** Set on a "Write tests" block: it writes drafts and runs each once. */
    writes: z.boolean().default(false),
});
export type AgentNodeTests = z.infer<typeof AgentNodeTests>;

/** The outputs of a Run tests block, which the worker picks from the results. */
export const TESTS_PASSED_OUTPUT = 'passed';
export const TESTS_FAILED_OUTPUT = 'failed';
/** The output field with the failures' report, read by the block a failure loops back to. */
export const TESTS_FAILURES_FIELD = 'failures';
export const TESTS_SUMMARY_FIELD = 'summary';

/** What an agent job knows of its tests. */
export const AgentJobTests = z.object({
    access: TestsAccess,
    run: TestRunSettings.nullable().default(null),
    writes: z.boolean().default(false),
    /** For a run from the library: the test keys to run. */
    selected: z.array(z.string()).default([]),
});
export type AgentJobTests = z.infer<typeof AgentJobTests>;

/**
 * The failures of a Run tests step, handed to the block a failed run loops back to: the
 * prompt shows them as "## Failed tests".
 */
export const AgentTestFailures = z.object({
    block: z.string().max(500),
    report: z.string().max(40_000),
});
export type AgentTestFailures = z.infer<typeof AgentTestFailures>;

const text = (max: number) => z.string().trim().max(max);

/** `list_tests`'s filters. */
export const ListTestsArgs = z.object({
    area: text(200).optional(),
    tag: text(60).optional(),
    ticket: text(60).optional(),
    text: text(200).optional(),
});
export type ListTestsArgs = z.infer<typeof ListTestsArgs>;

export const GetTestArgs = z.object({ id: text(64).min(1) });

/** `create_test`: its Markdown; `machine` writes `~/.landed/tests/<area>/<id>.md` on this worker. */
export const CreateTestArgs = z.object({
    markdown: z.string().min(1).max(MAX_TEST_MARKDOWN_LENGTH),
    place: z.enum(['landed', 'machine']).default('landed'),
});
export type CreateTestArgs = z.infer<typeof CreateTestArgs>;

export const UpdateTestArgs = z.object({
    id: text(64).min(1),
    markdown: z.string().min(1).max(MAX_TEST_MARKDOWN_LENGTH),
});
export type UpdateTestArgs = z.infer<typeof UpdateTestArgs>;

export const SaveTestScriptArgs = z.object({
    id: text(64).min(1),
    script: z.string().min(1).max(MAX_TEST_SCRIPT_LENGTH),
});
export type SaveTestScriptArgs = z.infer<typeof SaveTestScriptArgs>;

export const GetEnvironmentArgs = z.object({
    name: text(100).min(1),
    place: text(200).optional(),
});

export const CheckDataHookArgs = z.object({
    environment: text(100).min(1),
    hook: text(100).min(1),
});

/** One check's evidence as the agent reports it; a screenshot by its file path on the worker. */
export const ReportedEvidence = z.object({
    check: text(200).default(''),
    type: TestEvidenceType,
    detail: z.string().max(4000).default(''),
    passed: z.boolean().nullable().optional(),
    /** A PNG or JPEG file the agent saved (Playwright MCP's screenshot); the worker uploads it. */
    screenshot: z.string().max(1000).optional(),
});
export type ReportedEvidence = z.infer<typeof ReportedEvidence>;

export const ReportedTestResult = z.object({
    id: text(64).min(1),
    status: TestResultStatus,
    mode: TestRunMode.default('agent'),
    reason: z.string().max(1000).default(''),
    evidence: z.array(ReportedEvidence).max(30).default([]),
    verdict: TestVerdict.nullable().optional(),
    durationMs: z.number().int().min(0).nullable().optional(),
    costUsd: z.number().min(0).nullable().optional(),
});
export type ReportedTestResult = z.infer<typeof ReportedTestResult>;

/** `report_test_results`: the results on one environment; an empty list means none were picked. */
export const ReportTestResultsArgs = z.object({
    environment: text(100).min(1),
    results: z.array(ReportedTestResult).max(200),
});
export type ReportTestResultsArgs = z.infer<typeof ReportTestResultsArgs>;

/** A screenshot as the worker sends it: base64 bytes. */
export const UploadedScreenshot = z.object({
    mime: z.enum(['image/png', 'image/jpeg', 'image/webp']),
    data: z.base64().max(Math.ceil((1536 * 1024) / 3) * 4),
});
export type UploadedScreenshot = z.infer<typeof UploadedScreenshot>;

/**
 * `report_test_results` as the worker sends it: the screenshots read from their files,
 * each evidence item's `screenshot` replaced by the index of its upload.
 */
export const ReportTestResultsUpload = z.object({
    environment: text(100).min(1),
    results: z.array(
        ReportedTestResult.extend({
            evidence: z
                .array(
                    ReportedEvidence.omit({ screenshot: true }).extend({
                        upload: z.number().int().min(0).nullable().default(null),
                    }),
                )
                .max(30),
        }),
    ),
    uploads: z.array(UploadedScreenshot).max(12).default([]),
});
export type ReportTestResultsUpload = z.infer<typeof ReportTestResultsUpload>;

/** A test tool's answer: text for the agent, an error when refused. */
export const TestToolAnswer = z.object({
    text: z.string(),
    isError: z.boolean(),
    /** `create_test` on a machine / `update_test` / `save_test_script` of a machine test: what to write where. */
    machineWrite: z
        .object({
            path: z.string(),
            markdown: z.string().nullable(),
            script: z.string().nullable(),
        })
        .nullable()
        .default(null),
});
export type TestToolAnswer = z.infer<typeof TestToolAnswer>;

/** What the worker counts of a Run tests step's reports: the step's verdict. */
export interface TestVerdictSummary {
    readonly passed: number;
    readonly failed: number;
    readonly other: number;
    readonly reports: number;
}

/**
 * A Run tests step's verdict: `passed` when every selected test passed (skipped, blocked and
 * not confirmed do not fail it; nothing selected passes); `failed` when any failed or nothing
 * was reported at all.
 */
export function testRunVerdictOf(summary: TestVerdictSummary): 'passed' | 'failed' {
    if (summary.reports === 0) return 'failed';
    return summary.failed === 0 ? 'passed' : 'failed';
}

/** The library's "Run" menu: run these tests on an environment with an agent, on a worker. */
export const StartTestsRunInput = z.object({
    agentId: z.uuid(),
    workerId: z.uuid(),
    environment: z.string().trim().min(1).max(100),
    testKeys: z.array(z.string().trim().min(1).max(64)).min(1).max(200),
    projectId: z.uuid().nullable().default(null),
});
export type StartTestsRunInput = z.infer<typeof StartTestsRunInput>;
