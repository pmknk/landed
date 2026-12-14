import { z } from 'zod';
import {
    frontMatterBlock,
    frontMatterList,
    frontMatterText,
    parseFrontMatter,
} from './front-matter';

// Landed's own end-to-end tests (packages/api/testing). A test is Markdown with a front matter,
// written in plain language and walked by an agent in a real browser (Playwright MCP); Landed
// never writes tests into a repository. It lives in Landed (the workspace's, with versions) or
// on a worker's machine (`~/.landed/tests/**/*.md`, read only in Landed, run only on that
// worker). Folders are areas. A test an agent writes during a ticket is a draft of that ticket
// until the ticket is done or a person accepts it; an agent's change to an existing test is a
// pending revision until accepted. An agent may cache a Playwright script next to a test.
//
//   GET    /api/workspaces/:ws/tests?project=&ticket=          → 200 TestList
//   POST   /api/workspaces/:ws/tests            CreateTestInput → 201 TestCase
//   GET    /api/workspaces/:ws/tests/:testId                    → 200 TestDetail
//   PUT    /api/workspaces/:ws/tests/:testId    UpdateTestInput → 200 TestCase
//   DELETE /api/workspaces/:ws/tests/:testId                    → 204
//   POST   /api/workspaces/:ws/tests/:testId/accept | reject    → 200 TestCase
//   POST   /api/workspaces/:ws/tests/revisions/:id/accept | reject → 200 TestCase
//   POST   /api/workspaces/:ws/tests/machine/:id/copy           → 201 TestCase
//   GET    /api/workspaces/:ws/tests/tickets/:ticketId          → 200 TicketTests
//   GET    /api/workspaces/:ws/tests/images/:imageId            → the screenshot's bytes

export const TestId = z.uuid();
export type TestId = z.infer<typeof TestId>;

/** A test's key, e.g. `ADM-LOGIN-003`: letters, digits, `.`, `_`, `-`; unique per workspace. */
export const TestKey = z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
export type TestKey = z.infer<typeof TestKey>;

/** The longest test text (front matter and body). */
export const MAX_TEST_MARKDOWN_LENGTH = 50_000;
/** The longest cached Playwright script. */
export const MAX_TEST_SCRIPT_LENGTH = 200_000;

/** Where a test lives. */
export const TestSource = z.enum(['landed', 'machine']);
export type TestSource = z.infer<typeof TestSource>;

/**
 * A Landed test's state: `active` (every run may pick it), `draft` (written during a ticket,
 * seen only there until accepted or the ticket is done), `rejected` (a draft a person turned
 * down; kept for its history, never listed).
 */
export const TestStatus = z.enum(['active', 'draft', 'rejected']);
export type TestStatus = z.infer<typeof TestStatus>;

/** What a test's front matter says. */
export interface TestSpec {
    readonly key: string;
    readonly title: string;
    /** `auth/login`: a folder path; empty for none. */
    readonly area: string;
    readonly tags: readonly string[];
    /** Ticket keys it covers. */
    readonly linked: readonly string[];
    /** Projects it belongs to; empty = shared by every project of the workspace. */
    readonly projects: readonly string[];
    /** Roles to be signed in as; the environment says how. */
    readonly needs: readonly string[];
    /** Data hooks of the environment to run first. */
    readonly setup: readonly string[];
    /** Code paths (globs) that hint which changes it covers. */
    readonly code: readonly string[];
}

/** A test's text as read: its front matter, its body, and what is wrong with it. */
export interface ParsedTest {
    readonly spec: TestSpec;
    readonly body: string;
    /** Why it cannot be saved as it is (no `id`, a bad id, no title); empty when fine. */
    readonly problems: readonly string[];
}

/** An area as Landed keeps it: `/`-separated words, no leading or trailing `/`. */
export function normalArea(area: string): string {
    return area
        .split('/')
        .map((part) => part.trim())
        .filter((part) => part !== '' && part !== '.' && part !== '..')
        .join('/');
}

/** Reads a test's Markdown: `id`, `title`, `area`, `tags`, `linked`, `projects`, `needs`, `setup`, `code`. */
export function parseTestMarkdown(text: string, fallback: { area?: string } = {}): ParsedTest {
    const matter = parseFrontMatter(text);
    const fields = matter.fields;
    const key = frontMatterText(fields, 'id').trim();
    const title = frontMatterText(fields, 'title').trim();
    const problems: string[] = [];
    if (!matter.present)
        problems.push('It needs a front matter block (--- … ---) with an id and a title.');
    else {
        if (key === '') problems.push('The front matter needs an `id`, e.g. ADM-LOGIN-003.');
        else if (!TestKey.safeParse(key).success)
            problems.push(
                `The id "${key.slice(0, 64)}" may only have letters, digits, ".", "_" and "-".`,
            );
        if (title === '') problems.push('The front matter needs a `title`.');
        problems.push(...matter.problems.map((line) => `Front matter ${line} is not read.`));
    }
    const area = normalArea(frontMatterText(fields, 'area') || fallback.area || '');
    return {
        spec: {
            key,
            title,
            area,
            tags: frontMatterList(fields, 'tags'),
            linked: frontMatterList(fields, 'linked'),
            projects: frontMatterList(fields, 'projects'),
            needs: frontMatterList(fields, 'needs'),
            setup: frontMatterList(fields, 'setup'),
            code: frontMatterList(fields, 'code'),
        },
        body: matter.body,
        problems,
    };
}

/** A test's whole Markdown from its front matter fields and body. */
export function testMarkdownOf(spec: TestSpec, body: string): string {
    const head = frontMatterBlock(
        [
            ['id', spec.key],
            ['title', spec.title],
            ['area', spec.area],
            ['tags', [...spec.tags]],
            ['linked', [...spec.linked]],
            ['projects', [...spec.projects]],
            ['needs', [...spec.needs]],
            ['setup', [...spec.setup]],
            ['code', [...spec.code]],
        ],
        ['id', 'title'],
    );
    return `${head}\n${body.replace(/^\s*\n/, '')}`;
}

/** Whether a test belongs to a project: it names none (shared), or names its key or name. */
export function testBelongsTo(
    spec: Pick<TestSpec, 'projects'>,
    project: { readonly key: string; readonly name: string },
): boolean {
    if (spec.projects.length === 0) return true;
    const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const names = new Set([slug(project.key), slug(project.name)]);
    return spec.projects.some((one) => names.has(slug(one)));
}

/** A blank test for the editor. */
export const NEW_TEST_MARKDOWN = `---
id: AREA-001
title: What the user can do
area: area/feature
tags: [smoke]
linked: []
projects: []
needs: []
setup: []
code: []
---
## Steps
1. Open /…

## Expected
- E1 (text): …
- E2 (url): …
`;

/** How a test's step ended. */
export const TestResultStatus = z.enum(['passed', 'failed', 'blocked', 'skipped', 'not_confirmed']);
export type TestResultStatus = z.infer<typeof TestResultStatus>;

/** How it was run: its cached Playwright script, or an agent walking it in the browser. */
export const TestRunMode = z.enum(['script', 'agent']);
export type TestRunMode = z.infer<typeof TestRunMode>;

/** Why a test failed, as the agent judged it. */
export const TestVerdict = z.enum(['real_bug', 'test_outdated', 'flaky']);
export type TestVerdict = z.infer<typeof TestVerdict>;

/** What a check looked at. */
export const TestEvidenceType = z.enum(['text', 'url', 'network', 'dom', 'screenshot']);
export type TestEvidenceType = z.infer<typeof TestEvidenceType>;

/** One check of a run: what was expected (`E1`…), its kind, what was seen, a screenshot. */
export const TestEvidence = z.object({
    check: z.string().trim().max(200),
    type: TestEvidenceType,
    detail: z.string().max(4000),
    /** Whether the check held; null when the agent did not say. */
    passed: z.boolean().nullable().default(null),
    /** A screenshot Landed keeps, by id (`GET …/tests/images/:id`). */
    imageId: z.uuid().nullable().default(null),
});
export type TestEvidence = z.infer<typeof TestEvidence>;

/** One test's result on one environment. */
export const TestResult = z.object({
    id: z.uuid(),
    testKey: z.string(),
    /** The Landed test it ran, when it was one. */
    testId: TestId.nullable(),
    title: z.string(),
    source: TestSource,
    environment: z.string(),
    status: TestResultStatus,
    mode: TestRunMode,
    /** Why this run picked it (linked ticket, code hint, area, smoke…). */
    reason: z.string(),
    evidence: z.array(TestEvidence),
    verdict: TestVerdict.nullable(),
    durationMs: z.number().int().min(0).nullable(),
    costUsd: z.number().min(0).nullable(),
    workerId: z.uuid().nullable(),
    workerName: z.string().nullable(),
    ticketId: z.uuid().nullable(),
    ticketKey: z.string().nullable(),
    /** The step that ran it: its block's title, or the test run's agent. */
    stepTitle: z.string().nullable(),
    jobId: z.uuid().nullable(),
    createdAt: z.iso.datetime(),
});
export type TestResult = z.infer<typeof TestResult>;

/** A result in a row's strip: status, where and when. */
export const TestResultBrief = TestResult.pick({
    id: true,
    environment: true,
    status: true,
    mode: true,
    verdict: true,
    ticketKey: true,
    createdAt: true,
});
export type TestResultBrief = z.infer<typeof TestResultBrief>;

/** A change of a test an agent proposed during a ticket, waiting for a person. */
export const TestRevision = z.object({
    id: z.uuid(),
    testId: TestId,
    ticketId: z.uuid(),
    ticketKey: z.string(),
    markdown: z.string(),
    /** The test's text it was written against, for the diff. */
    baseMarkdown: z.string(),
    baseVersion: z.number().int().positive(),
    authorName: z.string().nullable(),
    createdAt: z.iso.datetime(),
});
export type TestRevision = z.infer<typeof TestRevision>;

/** A test as the web app and the agents read it. */
export const TestCase = z.object({
    /** A Landed test's id, or a machine test's row id. */
    id: z.uuid(),
    key: z.string(),
    title: z.string(),
    area: z.string(),
    tags: z.array(z.string()),
    linked: z.array(z.string()),
    projects: z.array(z.string()),
    needs: z.array(z.string()),
    setup: z.array(z.string()),
    code: z.array(z.string()),
    source: TestSource,
    /** A machine test's worker and its path under `~/.landed/tests`. */
    workerId: z.uuid().nullable(),
    workerName: z.string().nullable(),
    path: z.string().nullable(),
    markdown: z.string(),
    body: z.string(),
    status: TestStatus,
    /** A draft's ticket. */
    ticketId: z.uuid().nullable(),
    ticketKey: z.string().nullable(),
    version: z.number().int().positive(),
    script: z.string().nullable(),
    scriptUpdatedAt: z.iso.datetime().nullable(),
    /** Pending revisions agents proposed during tickets. */
    revisions: z.array(TestRevision),
    /** The latest result per environment. */
    lastResults: z.array(TestResultBrief),
    /** The latest results, newest first (at most 10). */
    recent: z.array(TestResultBrief),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
});
export type TestCase = z.infer<typeof TestCase>;

export const TestList = z.object({
    tests: z.array(TestCase),
    /** When each worker's machine tests were last read. */
    machines: z.array(
        z.object({
            workerId: z.uuid(),
            workerName: z.string(),
            online: z.boolean(),
            scannedAt: z.iso.datetime().nullable(),
        }),
    ),
});
export type TestList = z.infer<typeof TestList>;

/** One saved version of a Landed test. */
export const TestVersion = z.object({
    version: z.number().int().positive(),
    markdown: z.string(),
    byName: z.string().nullable(),
    /** What made it: a person's edit, an accepted revision, a copy… */
    note: z.string(),
    createdAt: z.iso.datetime(),
});
export type TestVersion = z.infer<typeof TestVersion>;

/** `GET …/tests/:testId`: the test, its versions (newest first) and its recent results. */
export const TestDetail = z.object({
    test: TestCase,
    versions: z.array(TestVersion),
    results: z.array(TestResult),
});
export type TestDetail = z.infer<typeof TestDetail>;

/** `POST …/tests`: a new Landed test, active at once. */
export const CreateTestInput = z.object({
    markdown: z.string().min(1).max(MAX_TEST_MARKDOWN_LENGTH),
    script: z.string().max(MAX_TEST_SCRIPT_LENGTH).nullable().default(null),
});
export type CreateTestInput = z.infer<typeof CreateTestInput>;

/** `PUT …/tests/:testId`: its text, against the version the person edited (else 409). */
export const UpdateTestInput = z.object({
    markdown: z.string().min(1).max(MAX_TEST_MARKDOWN_LENGTH),
    version: z.number().int().positive(),
});
export type UpdateTestInput = z.infer<typeof UpdateTestInput>;

/** `GET …/tests/tickets/:ticketId`: the ticket's results, drafts and pending revisions. */
export const TicketTests = z.object({
    results: z.array(TestResult),
    drafts: z.array(TestCase),
    revisions: z.array(TestRevision.extend({ testKey: z.string(), testTitle: z.string() })),
});
export type TicketTests = z.infer<typeof TicketTests>;

/** A worker's machine test as the worker reads it: its path under `~/.landed/tests`. */
export const WorkerMachineTest = z.object({
    path: z.string().min(1).max(500),
    markdown: z.string().max(MAX_TEST_MARKDOWN_LENGTH),
    script: z.string().max(MAX_TEST_SCRIPT_LENGTH).nullable(),
});
export type WorkerMachineTest = z.infer<typeof WorkerMachineTest>;

/** `POST /api/worker-api/tests/machine`: every machine test of the worker, as it is now. */
export const WorkerMachineTestsReport = z.object({
    tests: z.array(WorkerMachineTest).max(2000),
});
export type WorkerMachineTestsReport = z.infer<typeof WorkerMachineTestsReport>;
