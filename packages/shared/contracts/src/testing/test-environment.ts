import { z } from 'zod';
import { frontMatterList, frontMatterText, parseFrontMatter } from './front-matter';

// A test environment is a SKILL whose front matter says `kind: test-environment` — no entity of
// its own; it lives wherever skills live (Landed, a repository, a machine). Tests stay free of
// environments: the environment says where the app is (`url`, or `start` to run it on the
// worker), whether tests may change its data (`db_changes`), the worker secrets it needs (names
// only), how to sign in as each role ("## Logins", one "### <role>" each) and its data hooks
// ("## Data", one "### <name> · sql|api|command · changes data|read only" each, its command
// below). Landed refuses a hook that changes data on an environment where changes are
// forbidden: the tool answers with an error, whatever the prompt says.

/** The front matter `kind` that makes a skill a test environment. */
export const TEST_ENVIRONMENT_KIND = 'test-environment';

/** Whether tests may change the environment's data. */
export const TestDbChanges = z.enum(['allowed', 'forbidden']);
export type TestDbChanges = z.infer<typeof TestDbChanges>;

/** What a data hook runs. */
export const TestHookKind = z.enum(['sql', 'api', 'command']);
export type TestHookKind = z.infer<typeof TestHookKind>;

export const TestEnvironmentLogin = z.object({
    role: z.string(),
    steps: z.string(),
});
export type TestEnvironmentLogin = z.infer<typeof TestEnvironmentLogin>;

export const TestDataHook = z.object({
    name: z.string(),
    kind: TestHookKind,
    /** False only when the heading says "read only": an unmarked hook counts as changing data. */
    changesData: z.boolean(),
    /** The hook's text: its command, query or request. */
    command: z.string(),
});
export type TestDataHook = z.infer<typeof TestDataHook>;

/** A test environment, read from its skill. */
export const TestEnvironment = z.object({
    name: z.string(),
    description: z.string(),
    url: z.string(),
    /** A command that starts the app on the worker (local environments); empty for none. */
    start: z.string(),
    stop: z.string(),
    dbChanges: TestDbChanges,
    /** Worker secret names it needs; never their values. */
    secrets: z.array(z.string()),
    logins: z.array(TestEnvironmentLogin),
    hooks: z.array(TestDataHook),
});
export type TestEnvironment = z.infer<typeof TestEnvironment>;

/** Where an environment's skill lives, as list_skills names places. */
export const TestEnvironmentPlace = z.string();

/** An environment as `list_environments` and the web app list it. */
export const TestEnvironmentEntry = TestEnvironment.extend({
    /** `landed`, `repo:<key>` or `machine:<worker>`. */
    place: z.string(),
    /** A Landed skill's id; the folder for a repository or machine skill. */
    skillId: z.string(),
    folder: z.string(),
});
export type TestEnvironmentEntry = z.infer<typeof TestEnvironmentEntry>;

/** Whether a front matter `kind` makes a skill a test environment. */
export function isTestEnvironmentKind(kind: string | undefined | null): boolean {
    return (kind ?? '').trim().toLowerCase() === TEST_ENVIRONMENT_KIND;
}

/** The `## <heading>` section of a Markdown body: its text up to the next `## `. */
function sectionOf(body: string, heading: string): string {
    const lines = body.split(/\r?\n/);
    const start = lines.findIndex((line) =>
        new RegExp(`^##\\s+${heading}\\s*$`, 'i').test(line.trim()),
    );
    if (start === -1) return '';
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((line) => /^##\s/.test(line) && !/^###/.test(line));
    return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

/** The `### <title>` parts of a section, with their text. */
function subsectionsOf(section: string): { title: string; text: string }[] {
    const parts: { title: string; text: string[] }[] = [];
    for (const line of section.split(/\r?\n/)) {
        const heading = /^###\s+(.*)$/.exec(line.trim());
        if (heading !== null) parts.push({ title: (heading[1] ?? '').trim(), text: [] });
        else parts.at(-1)?.text.push(line);
    }
    return parts.map(({ title, text }) => ({ title, text: text.join('\n').trim() }));
}

/** A hook's command: its first fenced code block, else its text. */
function commandOf(text: string): string {
    const fenced = /```[^\n]*\n([\s\S]*?)```/.exec(text);
    return (fenced?.[1] ?? text).trim();
}

/** A data hook from its heading `name · kind · changes data|read only` and its text. */
function hookOf(title: string, text: string): TestDataHook {
    const parts = title
        .split(/\s*[·|]\s*|\s+-\s+/)
        .map((part) => part.trim())
        .filter((part) => part !== '');
    const name = (parts[0] ?? '').replace(/`/g, '');
    const kind = TestHookKind.safeParse(
        parts.find((part) => TestHookKind.safeParse(part.toLowerCase()).success)?.toLowerCase(),
    );
    const readOnly = parts.some((part) => /^read[ -]?only$/i.test(part));
    return {
        name,
        kind: kind.success ? kind.data : 'command',
        changesData: !readOnly,
        command: commandOf(text),
    };
}

/**
 * Reads a skill's SKILL.md text as a test environment; null when its front matter does not say
 * `kind: test-environment`. `fallbackName` names it when the front matter has no `name`.
 */
export function testEnvironmentOf(text: string, fallbackName = ''): TestEnvironment | null {
    const matter = parseFrontMatter(text);
    if (!isTestEnvironmentKind(frontMatterText(matter.fields, 'kind'))) return null;
    const db = frontMatterText(matter.fields, 'db_changes').trim().toLowerCase();
    return {
        name: frontMatterText(matter.fields, 'name').trim() || fallbackName,
        description: frontMatterText(matter.fields, 'description').trim(),
        url: frontMatterText(matter.fields, 'url').trim(),
        start: frontMatterText(matter.fields, 'start').trim(),
        stop: frontMatterText(matter.fields, 'stop').trim(),
        // Anything but "allowed" forbids changes: the safe side.
        dbChanges: db === 'allowed' ? 'allowed' : 'forbidden',
        secrets: frontMatterList(matter.fields, 'secrets'),
        logins: subsectionsOf(sectionOf(matter.body, 'Logins')).map(({ title, text }) => ({
            role: title,
            steps: text,
        })),
        hooks: subsectionsOf(sectionOf(matter.body, 'Data'))
            .map(({ title, text }) => hookOf(title, text))
            .filter((hook) => hook.name !== ''),
    };
}

/** Whether a data hook may run on the environment, and why not. */
export function dataHookCheck(
    environment: Pick<TestEnvironment, 'name' | 'dbChanges' | 'hooks'>,
    hookName: string,
): { allowed: true; hook: TestDataHook } | { allowed: false; reason: string } {
    const hook = environment.hooks.find(
        (one) => one.name.toLowerCase() === hookName.trim().toLowerCase(),
    );
    if (hook === undefined) {
        return {
            allowed: false,
            reason: `The environment ${environment.name} has no data hook "${hookName}". Its hooks: ${environment.hooks.map(({ name }) => name).join(', ') || 'none'}.`,
        };
    }
    if (hook.changesData && environment.dbChanges !== 'allowed') {
        return {
            allowed: false,
            reason: `Refused: the hook "${hook.name}" changes data and ${environment.name} forbids data changes (db_changes: forbidden). Do not run it; mark tests that need it as blocked.`,
        };
    }
    return { allowed: true, hook };
}

/** An example environment skill for the editor. */
export const NEW_TEST_ENVIRONMENT_FRONT_MATTER = `kind: test-environment
url: http://localhost:3000
start: npm run dev
db_changes: allowed
secrets: [ADMIN_PASSWORD]`;
