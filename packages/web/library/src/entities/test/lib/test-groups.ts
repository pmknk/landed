import {
    skillMarkdownOf,
    testEnvironmentOf,
    type Skill,
    type TestCase,
    type TestEnvironment,
} from '@landed/contracts';

/** How the Tests page groups rows within a source. */
export type TestGrouping = 'area' | 'tag' | 'project';

/** The groups a test goes in: its area (one), each tag, or each project ("shared" when none). */
export function groupKeysOf(test: TestCase, grouping: TestGrouping, none: string): string[] {
    switch (grouping) {
        case 'area':
            return [test.area || none];
        case 'tag':
            return test.tags.length > 0 ? [...test.tags] : [none];
        case 'project':
            return test.projects.length > 0 ? [...test.projects] : [none];
    }
}

/** Tests in groups by key, the keys sorted with `none` last. */
export function groupTests(
    tests: readonly TestCase[],
    grouping: TestGrouping,
    none: string,
): { key: string; tests: TestCase[] }[] {
    const groups = new Map<string, TestCase[]>();
    for (const test of tests) {
        for (const key of groupKeysOf(test, grouping, none)) {
            groups.set(key, [...(groups.get(key) ?? []), test]);
        }
    }
    return [...groups.entries()]
        .sort(([a], [b]) => (a === none ? 1 : b === none ? -1 : a.localeCompare(b)))
        .map(([key, list]) => ({ key, tests: list }));
}

/** A Landed skill's test environment, when its front matter says `kind: test-environment`. */
export function environmentOfSkill(skill: Skill): TestEnvironment | null {
    return testEnvironmentOf(skillMarkdownOf(skill), skill.folderName);
}
