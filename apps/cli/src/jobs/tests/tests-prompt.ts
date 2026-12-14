import { testToolsOf, type AgentJobSpec, type TestSelection } from '@landed/contracts';

// The prompt sections of a step with test tools (contracts `testing/test-tools.ts`): what the
// tests are and how to use them for its permission, the Run tests protocol, and the failures a
// Run tests step handed back when it looped to this block.

const SELECTION: Readonly<Record<TestSelection, string>> = {
    related: 'only the tests related to this change',
    relatedSmoke: 'the tests related to this change, plus every test tagged smoke',
    full: 'every test you can see',
    tags: 'the tests with the tags below',
};

const ABOUT =
    "Landed keeps its own end-to-end tests: Markdown with a front matter (id, title, area, tags, linked tickets, projects, needs = roles to sign in as, setup = data hooks, code = path hints), then plain-language steps and expected results, each with its evidence type (text, url, network, dom, screenshot). An agent walks them in a real browser with the Playwright MCP tools. They are NOT the repository's tests: never write or change test files in a repository for them. Test environments are skills with `kind: test-environment` (list_environments): where the app runs, how to start it, how to sign in per role, its data hooks and whether data may change.";

const RUN_PROTOCOL = [
    '1. Pick the tests (list_tests): a test linked to this ticket, a test whose `code` hints match the files this change touched (`git diff --name-only` against the main branch), tests of the same area or tags, and smoke tests when asked. Note for each the reason it was picked.',
    '2. Resolve the environment (get_environment). If it has a `start` command and its url does not answer, start the app on this worker with it in the background and wait until the url answers; stop it with `stop` when done. Never print secrets: they are in environment variables of their names.',
    '3. Sign in once per role a test needs (the environment\'s "## Logins") and reuse that browser session for the other tests of the role.',
    '4. Before a test, run its `setup` hooks: call check_data_hook for each and run only what it allows. A refused hook means the test is `blocked`, never run it anyway.',
    "5. If the test has a cached script, run it first: write it to a new temporary folder on this worker (never into the repository) and run `npx playwright test` there against the environment's url. Passed: report it with mode `script`.",
    '6. Without a script, or when the script failed, walk the test yourself with the Playwright MCP tools, step by step, checking every expected result and collecting its evidence (a screenshot file path for screenshot checks). If you fail too, it is a real failure; if you pass where the script failed, the script is outdated: write a new one and cache it with save_test_script.',
    '7. Re-check a real failure once before you report it, then give it a verdict: real_bug, test_outdated or flaky.',
    '8. Report every picked test with report_test_results, once per environment: status (passed, failed, blocked, skipped, not_confirmed), mode, reason, evidence and, for failures, the verdict. Report an empty list when no test was picked.',
].join('\n');

/** The "## Tests" section of a step with test tools; none without them. */
export function testsSection(spec: AgentJobSpec): string[] {
    const tests = spec.tests;
    if (tests === null || tests.access === 'none') return [];
    const tools = testToolsOf(tests.access)
        .map((name) => `\`${name}\``)
        .join(', ');
    const parts = ['## Tests', ABOUT, `Your test tools: ${tools}.`];
    if (tests.access === 'read') {
        parts.push(
            'You may read the tests that will check this work, to know what must hold; you may not change them or their scripts.',
        );
    }
    if (tests.writes || tests.access === 'write') {
        parts.push(
            [
                '### Writing tests',
                "Write or update the tests this ticket's change needs with create_test / update_test: reuse an existing test before you write a new one, keep the steps in the user's words, give every expected result an id (E1, E2…) and an evidence type, link the ticket in `linked`, set `area`, `tags` and `code` hints. In this ticket a new test is a draft and a change of an existing one a pending revision, until a person accepts it or the ticket is done.",
                'Explore the app on a test environment in the browser first (Playwright MCP) so the steps are real. Then run each new or changed test once and report it with report_test_results: a test that cannot be executed is not done.',
            ].join('\n\n'),
        );
    }
    const run = tests.run;
    if (run !== null || tests.selected.length > 0) {
        const environment =
            run?.environment ??
            'not set: if the ticket or the task does not say which, ask a person with ask_person, offering the names from list_environments';
        const limits = [
            run?.maxTests != null ? `at most ${run.maxTests} tests` : null,
            run?.maxCostUsd != null ? `at most $${run.maxCostUsd} of your spend on tests` : null,
            run?.maxMinutes != null ? `at most ${run.maxMinutes} minutes` : null,
        ].filter((line): line is string => line !== null);
        parts.push(
            [
                '### Running tests',
                `Environment: ${environment}.`,
                tests.selected.length > 0
                    ? `Run exactly these tests: ${tests.selected.join(', ')}.`
                    : `Selection: ${SELECTION[run?.selection ?? 'related']}${run?.selection === 'tags' && run.tags.length > 0 ? ` (${run.tags.join(', ')})` : ''}.`,
                limits.length > 0 ? `Limits: ${limits.join(', ')}; skip the rest and say so.` : '',
                RUN_PROTOCOL,
                run !== null
                    ? "This step's output is decided by what you report: it passes when every picked test passed (skipped, blocked and not confirmed do not fail it) and fails otherwise, whatever output you pick."
                    : '',
            ]
                .filter((line) => line !== '')
                .join('\n\n'),
        );
    }
    return parts;
}

/** The failures a Run tests step looped back with, for the block it came back to. */
export function testFailuresSection(spec: AgentJobSpec): string[] {
    const failures = spec.testFailures;
    if (failures === null || failures.report.trim() === '') return [];
    return [
        `## Failed tests (from "${failures.block}")`,
        'These Landed tests failed on your last change. Fix the code so they pass; do not change the tests (you cannot), and say in your notes what you fixed for each.',
        `----- begin failures -----\n${failures.report.trim()}\n----- end failures -----`,
    ];
}
