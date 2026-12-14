import { lstat, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import {
    ReportTestResultsArgs,
    TESTS_FAILED_OUTPUT,
    TESTS_FAILURES_FIELD,
    TESTS_PASSED_OUTPUT,
    TESTS_SUMMARY_FIELD,
    TestToolName,
    testRunVerdictOf,
    testToolName,
    testToolsOf,
    type ReportTestResultsUpload,
    type ReportedTestResult,
    type TestToolAnswer,
    type TestsAccess,
    type UploadedScreenshot,
} from '@landed/contracts';
import type { WorkerApiClient } from '../../worker/api-client';
import type { ToolAnswer, ToolDescription } from '../agent/tools-endpoint';
import { machineTestsDir } from './machine-tests';

// The worker's side of the Landed test tools (contracts `testing/test-tools.ts`): each call goes
// to `POST worker-api/jobs/:jobId/tests/:tool`, where the API checks the job's permission. The
// worker reads the screenshots a report names (images only, small), writes machine tests the
// API answers with (`machineWrite`, only under `<landed home>/tests`), and counts the reported
// results for a Run tests step's verdict.

const text = (description: string) => ({ type: 'string', description });

/** What each test tool says it does, and its input. */
const DESCRIPTIONS: Readonly<
    Record<TestToolName, { description: string; inputSchema: Record<string, unknown> }>
> = {
    list_tests: {
        description:
            "List Landed's end-to-end tests this step can see (the workspace's active tests, this ticket's drafts and this worker's machine tests): id, title, area, tags, linked tickets, projects, needs (roles), setup (data hooks), code hints, whether a Playwright script is cached, and the last result per environment. All filters optional.",
        inputSchema: {
            type: 'object',
            properties: {
                area: text('Only tests whose area starts with this, e.g. auth/login.'),
                tag: text('Only tests with this tag, e.g. smoke.'),
                ticket: text('Only tests linked to this ticket key, e.g. FCA-22816.'),
                text: text('Words in the id, title or steps.'),
            },
            additionalProperties: false,
        },
    },
    get_test: {
        description:
            'One test by its id: its whole Markdown (front matter, steps, expected results), its cached Playwright script if any, and its recent results.',
        inputSchema: {
            type: 'object',
            properties: { id: text('The test id, e.g. ADM-LOGIN-003.') },
            required: ['id'],
            additionalProperties: false,
        },
    },
    list_environments: {
        description:
            "List the workspace's test environments (skills with kind: test-environment): name, place, url, start command, db_changes, secret names, roles it can sign in as and its data hooks.",
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    get_environment: {
        description:
            'One test environment by name: its url, how to start and stop it locally, db_changes, secret names, the sign-in steps per role and its data hooks.',
        inputSchema: {
            type: 'object',
            properties: {
                name: text('The environment name, e.g. env-qa.'),
                place: text('Where its skill lives, as list_environments shows it (optional).'),
            },
            required: ['name'],
            additionalProperties: false,
        },
    },
    check_data_hook: {
        description:
            'Call before running ANY data hook of an environment: it says whether the hook may run there and gives its command. A hook that changes data is refused on an environment whose db_changes is forbidden: then do not run it, and report the tests that need it as blocked.',
        inputSchema: {
            type: 'object',
            properties: {
                environment: text('The environment name.'),
                hook: text('The hook name, e.g. reset-locked-user.'),
            },
            required: ['environment', 'hook'],
            additionalProperties: false,
        },
    },
    report_test_results: {
        description:
            'Report the results of the tests you ran on one environment; call it once per environment (an empty list when no test was selected). Give every test its status, how it ran (script or agent), why it was selected, the evidence per expected result and, for a failure, your verdict.',
        inputSchema: {
            type: 'object',
            properties: {
                environment: text('The environment the tests ran on.'),
                results: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            id: text('The test id.'),
                            status: {
                                type: 'string',
                                enum: ['passed', 'failed', 'blocked', 'skipped', 'not_confirmed'],
                            },
                            mode: { type: 'string', enum: ['script', 'agent'] },
                            reason: text(
                                'Why it was selected: linked ticket, code hint vs changed files, same area or tag, smoke.',
                            ),
                            evidence: {
                                type: 'array',
                                items: {
                                    type: 'object',
                                    properties: {
                                        check: text('The expected result it checks, e.g. E2.'),
                                        type: {
                                            type: 'string',
                                            enum: ['text', 'url', 'network', 'dom', 'screenshot'],
                                        },
                                        detail: text('What you saw.'),
                                        passed: { type: 'boolean' },
                                        screenshot: text(
                                            'The path of a PNG or JPEG screenshot you saved (optional).',
                                        ),
                                    },
                                    required: ['type', 'detail'],
                                },
                            },
                            verdict: {
                                type: 'string',
                                enum: ['real_bug', 'test_outdated', 'flaky'],
                                description: 'For a failure: what you think it is.',
                            },
                            durationMs: { type: 'number' },
                            costUsd: { type: 'number' },
                        },
                        required: ['id', 'status'],
                    },
                },
            },
            required: ['environment', 'results'],
            additionalProperties: false,
        },
    },
    save_test_script: {
        description:
            "Cache a Playwright script (a *.spec.ts file's text) for a test, after the test passed when you walked it: later runs try the script first. It is Landed's cache, not a test of the repository.",
        inputSchema: {
            type: 'object',
            properties: {
                id: text('The test id.'),
                script: text(
                    'The whole *.spec.ts text, self-contained (no imports but @playwright/test).',
                ),
            },
            required: ['id', 'script'],
            additionalProperties: false,
        },
    },
    create_test: {
        description:
            'Write a new Landed test: Markdown with a front matter (id, title, area, tags, linked, projects, needs, setup, code), then "## Steps" in plain language and "## Expected" with one line per check and its evidence type (text, url, network, dom, screenshot). Inside a ticket it is a draft of the ticket until a person accepts it or the ticket is done. Never write tests into a repository.',
        inputSchema: {
            type: 'object',
            properties: {
                markdown: text('The whole test Markdown.'),
                place: {
                    type: 'string',
                    enum: ['landed', 'machine'],
                    description:
                        '"landed" (default) or "machine": ~/.landed/tests on this worker (not inside a ticket).',
                },
            },
            required: ['markdown'],
            additionalProperties: false,
        },
    },
    update_test: {
        description:
            "Change a test's Markdown (the same id). Inside a ticket a change of an active test is a pending revision a person accepts; a draft of this ticket changes at once.",
        inputSchema: {
            type: 'object',
            properties: {
                id: text('The test id.'),
                markdown: text('The whole new Markdown, id unchanged.'),
            },
            required: ['id', 'markdown'],
            additionalProperties: false,
        },
    },
};

/** The test tools of a permission, as MCP lists them. */
export function testToolDescriptions(access: TestsAccess): ToolDescription[] {
    return testToolsOf(access).map((name) => ({ name, ...DESCRIPTIONS[name] }));
}

/** The test tools of a permission by `claude` name, for `--allowedTools`. */
export const testToolNamesOf = (access: TestsAccess): string[] =>
    testToolsOf(access).map(testToolName);

/** The largest screenshot read from a file. */
const MAX_SCREENSHOT_BYTES = 1.5 * 1024 * 1024;
/** The most screenshots one report uploads. */
const MAX_SCREENSHOTS = 12;

const IMAGE_TYPES: Readonly<Record<string, UploadedScreenshot['mime']>> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
};

/** Whether the bytes start like the image type their extension says. */
function looksLike(mime: UploadedScreenshot['mime'], bytes: Buffer): boolean {
    if (mime === 'image/png') return bytes.subarray(0, 4).toString('hex') === '89504e47';
    if (mime === 'image/jpeg') return bytes.subarray(0, 2).toString('hex') === 'ffd8';
    return bytes.subarray(8, 12).toString('ascii') === 'WEBP';
}

/** A screenshot file the agent named: a small image, a plain file, or null. */
async function screenshotOf(path: string, cwd: string): Promise<UploadedScreenshot | null> {
    const file = isAbsolute(path) ? path : resolve(cwd, path);
    const mime = IMAGE_TYPES[extname(file).toLowerCase()];
    if (mime === undefined) return null;
    const info = await lstat(file).catch(() => null);
    if (info === null || !info.isFile() || info.size > MAX_SCREENSHOT_BYTES) return null;
    const bytes = await readFile(file).catch(() => null);
    if (bytes === null || !looksLike(mime, bytes)) return null;
    return { mime, data: bytes.toString('base64') };
}

/** One failed result in words, for the step's `failures` and the loop back. */
function failureText(result: ReportedTestResult, environment: string): string {
    const failed = result.evidence.filter((item) => item.passed === false);
    const lines = (failed.length > 0 ? failed : result.evidence).map(
        (item) => `  - ${item.check ? `${item.check} ` : ''}(${item.type}): ${item.detail}`,
    );
    return [
        `- ${result.id} on ${environment}: failed${result.verdict ? ` (${result.verdict})` : ''}${result.reason ? ` — selected: ${result.reason}` : ''}`,
        ...lines,
    ].join('\n');
}

export interface WorkerTestToolsOptions {
    readonly api: WorkerApiClient;
    readonly jobId: string;
    readonly access: TestsAccess;
    readonly signal: AbortSignal;
    /** The folder relative screenshot paths are read from. */
    readonly cwd: string;
    /** Told of what happened, for the run log. */
    readonly log: (line: string) => void;
    /** Told after machine tests were written, to send them to Landed again. */
    readonly onMachineWrite?: () => void;
}

/** A job's test tools on the worker, and what its reports said. */
export class WorkerTestTools {
    private readonly reported = new Map<
        string,
        { result: ReportedTestResult; environment: string }
    >();
    private reports = 0;

    constructor(private readonly options: WorkerTestToolsOptions) {}

    describe(): ToolDescription[] {
        return testToolDescriptions(this.options.access);
    }

    /** Whether `name` (an MCP name) is one of this job's test tools. */
    handles(name: string): boolean {
        const tool = TestToolName.safeParse(name);
        return tool.success && testToolsOf(this.options.access).includes(tool.data);
    }

    async call(name: string, args: Record<string, unknown>): Promise<ToolAnswer> {
        const tool = TestToolName.parse(name);
        let body: unknown = args;
        let parsedReport: ReportTestResultsArgs | null = null;
        if (tool === 'report_test_results') {
            const parsed = ReportTestResultsArgs.safeParse(args);
            if (!parsed.success) {
                const lines = parsed.error.issues
                    .slice(0, 6)
                    .map((issue) => `- ${issue.path.join('.') || 'input'}: ${issue.message}`);
                return {
                    text: `report_test_results was not done; fix these and call again:\n${lines.join('\n')}`,
                    isError: true,
                };
            }
            parsedReport = parsed.data;
            body = await this.uploadOf(parsed.data);
        }
        const answer: TestToolAnswer = await this.options.api.testTool(
            this.options.jobId,
            tool,
            body,
            this.options.signal,
        );
        if (answer.machineWrite !== null && !answer.isError) {
            const written = await this.writeMachine(answer.machineWrite);
            if (written !== null) return { text: written, isError: true };
            this.options.onMachineWrite?.();
        }
        if (parsedReport !== null && !answer.isError) {
            this.reports += 1;
            for (const result of parsedReport.results) {
                this.reported.set(`${result.id.toLowerCase()}@${parsedReport.environment}`, {
                    result,
                    environment: parsedReport.environment,
                });
            }
            this.options.log(`🧪 ${answer.text}`);
        }
        return { text: answer.text, isError: answer.isError };
    }

    /**
     * A Run tests step's output from what was reported: "passed" when every test passed
     * (skipped, blocked and not confirmed do not fail it), else "failed" with the failures.
     */
    verdict(): { output: string; data: Record<string, string> } {
        const all = [...this.reported.values()];
        const failed = all.filter(({ result }) => result.status === 'failed');
        const passed = all.filter(({ result }) => result.status === 'passed').length;
        const output = testRunVerdictOf({
            passed,
            failed: failed.length,
            other: all.length - passed - failed.length,
            reports: this.reports,
        });
        const summary =
            this.reports === 0
                ? 'No test results were reported.'
                : `${all.length} test result${all.length === 1 ? '' : 's'}: ${passed} passed, ${failed.length} failed, ${all.length - passed - failed.length} skipped, blocked or not confirmed.`;
        return output === TESTS_PASSED_OUTPUT
            ? { output, data: { [TESTS_SUMMARY_FIELD]: summary } }
            : {
                  output: TESTS_FAILED_OUTPUT,
                  data: {
                      [TESTS_SUMMARY_FIELD]: summary,
                      [TESTS_FAILURES_FIELD]:
                          failed.length === 0
                              ? 'The Run tests step reported no results: run the selected tests and report them.'
                              : failed
                                    .map(({ result, environment }) =>
                                        failureText(result, environment),
                                    )
                                    .join('\n'),
                  },
              };
    }

    /** The report as the API takes it: screenshots read from their files. */
    private async uploadOf(report: ReportTestResultsArgs): Promise<ReportTestResultsUpload> {
        const uploads: UploadedScreenshot[] = [];
        const results = [];
        for (const result of report.results) {
            const evidence = [];
            for (const item of result.evidence) {
                let upload: number | null = null;
                if (item.screenshot !== undefined && uploads.length < MAX_SCREENSHOTS) {
                    const image = await screenshotOf(item.screenshot, this.options.cwd);
                    if (image === null) {
                        this.options.log(`! Screenshot not attached: ${item.screenshot}`);
                    } else {
                        uploads.push(image);
                        upload = uploads.length - 1;
                    }
                }
                evidence.push({
                    check: item.check,
                    type: item.type,
                    detail: item.detail,
                    passed: item.passed ?? null,
                    upload,
                });
            }
            results.push({ ...result, evidence });
        }
        return { environment: report.environment, results, uploads };
    }

    /** Writes a machine test or its script under `<landed home>/tests`; an error, or null. */
    private async writeMachine(write: {
        path: string;
        markdown: string | null;
        script: string | null;
    }): Promise<string | null> {
        const root = machineTestsDir();
        const file = resolve(root, write.path);
        const inside = relative(root, file);
        if (inside.startsWith('..') || isAbsolute(inside) || inside === '') {
            return `Refused: ${write.path} is not inside ~/.landed/tests.`;
        }
        const content = write.markdown ?? write.script;
        if (content === null) return null;
        await mkdir(dirname(file), { recursive: true });
        const existing = await lstat(file).catch(() => null);
        if (existing !== null && !existing.isFile()) return `Refused: ${write.path} is not a file.`;
        const temp = join(dirname(file), `.landed-tmp-${process.pid}-${Date.now()}`);
        await writeFile(temp, content);
        await rename(temp, file);
        this.options.log(`✎ Wrote ~/.landed/tests/${inside}`);
        return null;
    }
}
