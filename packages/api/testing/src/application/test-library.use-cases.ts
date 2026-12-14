import type { Clock, IdGenerator } from '@landed/kernel';
import {
    Role,
    TestId,
    WorkspaceId,
    parseTestMarkdown,
    type CreateTestInput,
    type TestCase,
    type TestDetail,
    type TestEnvironmentEntry,
    type TestList,
    type TicketTests,
    type UpdateTestInput,
} from '@landed/contracts';
import {
    InvalidTest,
    NotAllowedToEditTests,
    TestChanged,
    TestKeyTaken,
    TestNotFound,
} from '../domain/testing.errors';
import type { StoredTest, TestStore } from '../domain/ports/test-store';
import type {
    TestEnvironments,
    TestingPeople,
    TestingWorkspaces,
    TestTickets,
    TestWorkers,
} from '../domain/ports/testing-ports';
import {
    landedTestViewOf,
    machineTestViewOf,
    resultViewOf,
    resultsByKey,
    revisionViewOf,
    versionViewOf,
} from './test-views';

/** How many results the library reads to show each test's last runs. */
const RESULTS_READ = 3000;

export interface TestLibraryDeps {
    readonly store: TestStore;
    readonly workspaces: TestingWorkspaces;
    readonly people: TestingPeople;
    readonly tickets: TestTickets;
    readonly workers: TestWorkers;
    readonly environments: TestEnvironments;
    readonly clock: Clock;
    readonly ids: IdGenerator;
}

interface Caller {
    readonly userId: string;
    readonly workspaceId: string;
}

const EDITING_ROLES: readonly Role[] = [Role.enum.Owner, Role.enum.Admin];

/** The caller's role; `TestNotFound` for anyone outside the workspace. */
async function roleOf(deps: TestLibraryDeps, caller: Caller): Promise<Role> {
    if (!WorkspaceId.safeParse(caller.workspaceId).success) throw new TestNotFound();
    const role = await deps.workspaces.roleOf(caller.userId, caller.workspaceId);
    if (role === null) throw new TestNotFound();
    return role;
}

async function assertEditor(deps: TestLibraryDeps, caller: Caller): Promise<void> {
    if (!EDITING_ROLES.includes(await roleOf(deps, caller))) throw new NotAllowedToEditTests();
}

/** A test's text read and checked: its front matter must have an id and a title. */
export function checkedTest(markdown: string) {
    const parsed = parseTestMarkdown(markdown);
    if (parsed.problems.length > 0) throw new InvalidTest(parsed.problems);
    return parsed;
}

/** Whether another live test (not rejected) of the workspace has the key. */
export function keyTaken(
    tests: readonly StoredTest[],
    key: string,
    except: string | null = null,
): boolean {
    return tests.some(
        (test) =>
            test.id !== except &&
            test.status !== 'rejected' &&
            test.spec.key.toLowerCase() === key.toLowerCase(),
    );
}

async function workerNames(deps: TestLibraryDeps, workspaceId: string) {
    const workers = await deps.workers.list(workspaceId);
    return { workers, names: new Map(workers.map(({ id, name }) => [id, name])) };
}

/**
 * Makes the drafts of finished tickets active and applies their pending revisions: a ticket's
 * test changes land when the ticket is done. Called before a list is read and from time to time.
 */
export async function promoteFinishedDrafts(
    deps: Pick<TestLibraryDeps, 'store' | 'tickets' | 'clock'>,
    workspaceId: string,
): Promise<void> {
    const tests = await deps.store.listTests(workspaceId);
    const drafts = tests.filter((test) => test.status === 'draft' && test.ticketId !== null);
    const revisions = await deps.store.pendingRevisions(workspaceId);
    const ticketIds = [
        ...new Set([
            ...drafts.map(({ ticketId }) => ticketId ?? ''),
            ...revisions.map(({ ticketId }) => ticketId),
        ]),
    ].filter((id) => id !== '');
    if (ticketIds.length === 0) return;
    const done = new Set(
        (await deps.tickets.many(workspaceId, ticketIds))
            .filter((ticket) => ticket.done)
            .map(({ id }) => id),
    );
    const now = deps.clock.now();
    for (const draft of drafts) {
        if (draft.ticketId === null || !done.has(draft.ticketId)) continue;
        if (keyTaken(tests, draft.spec.key, draft.id)) continue;
        await deps.store.saveTest(
            { ...draft, status: 'active', updatedAt: now },
            draft.version,
            null,
        );
    }
    for (const revision of revisions) {
        if (!done.has(revision.ticketId)) continue;
        await applyRevision(deps, workspaceId, revision.id, null, `${revision.ticketKey} done`);
    }
}

/** Applies a pending revision to its test as a new version. */
async function applyRevision(
    deps: Pick<TestLibraryDeps, 'store' | 'clock'>,
    workspaceId: string,
    revisionId: string,
    byName: string | null,
    note: string,
): Promise<StoredTest> {
    const revision = await deps.store.getRevision(workspaceId, revisionId);
    if (revision === null || revision.state !== 'pending') throw new TestNotFound();
    const test = await deps.store.getTest(workspaceId, revision.testId);
    if (test === null) throw new TestNotFound();
    const parsed = parseTestMarkdown(revision.markdown);
    const now = deps.clock.now();
    const saved: StoredTest = {
        ...test,
        spec: parsed.problems.length > 0 ? test.spec : parsed.spec,
        markdown: revision.markdown,
        body: parsed.body,
        version: test.version + 1,
        updatedAt: now,
    };
    await deps.store.saveTest(saved, test.version, {
        testId: test.id,
        version: saved.version,
        markdown: revision.markdown,
        byName: byName ?? revision.authorName,
        note,
        createdAt: now,
    });
    await deps.store.setRevisionState(revision.id, 'accepted');
    return saved;
}

/**
 * The tests of a workspace for its members (contracts `testing/test-case.schema.ts`): the
 * Library's Tests page and a test's page, a ticket's Tests tab, and an Owner's or an Admin's
 * changes. Every member reads them and accepts or rejects a ticket's test changes; only an
 * Owner or an Admin creates, edits, copies or deletes a test (`NotAllowedToEditTests`).
 */
export class TestLibrary {
    constructor(private readonly deps: TestLibraryDeps) {}

    /** Active Landed tests and every worker's machine tests, with their last results. */
    async list(caller: Caller): Promise<TestList> {
        await roleOf(this.deps, caller);
        await promoteFinishedDrafts(this.deps, caller.workspaceId);
        const [tests, machine, results, scans, revisions, { workers, names }] = await Promise.all([
            this.deps.store.listTests(caller.workspaceId),
            this.deps.store.listMachineTests(caller.workspaceId),
            this.deps.store.listResults(caller.workspaceId, { limit: RESULTS_READ }),
            this.deps.store.machineScans(caller.workspaceId),
            this.deps.store.pendingRevisions(caller.workspaceId),
            workerNames(this.deps, caller.workspaceId),
        ]);
        const byKey = resultsByKey(results);
        const scanned = new Map(scans.map(({ workerId, scannedAt }) => [workerId, scannedAt]));
        return {
            tests: [
                ...tests
                    .filter((test) => test.status === 'active')
                    .map((test) =>
                        landedTestViewOf(
                            test,
                            byKey.get(test.spec.key.toLowerCase()),
                            revisions.filter(({ testId }) => testId === test.id),
                        ),
                    ),
                ...machine.map((test) =>
                    machineTestViewOf(test, names, byKey.get(test.spec.key.toLowerCase())),
                ),
            ].sort((a, b) => a.key.localeCompare(b.key)),
            machines: workers
                .filter(({ id }) => scanned.has(id))
                .map(({ id, name, online }) => ({
                    workerId: id,
                    workerName: name,
                    online,
                    scannedAt: scanned.get(id)?.toISOString() ?? null,
                })),
        };
    }

    /** A test (Landed or machine) with its versions and its recent results. */
    async get(caller: Caller & { testId: string }): Promise<TestDetail> {
        await roleOf(this.deps, caller);
        if (!TestId.safeParse(caller.testId).success) throw new TestNotFound();
        const { names } = await workerNames(this.deps, caller.workspaceId);
        const landed = await this.deps.store.getTest(caller.workspaceId, caller.testId);
        if (landed !== null && landed.status !== 'rejected') {
            const [versions, results, revisions] = await Promise.all([
                this.deps.store.listVersions(landed.id),
                this.deps.store.listResults(caller.workspaceId, {
                    testKeys: [landed.spec.key],
                    limit: 50,
                }),
                this.deps.store.pendingRevisions(caller.workspaceId, { testId: landed.id }),
            ]);
            return {
                test: landedTestViewOf(landed, results, revisions),
                versions: versions.map(versionViewOf),
                results: results.map((result) => resultViewOf(result, names)),
            };
        }
        const machine = (await this.deps.store.listMachineTests(caller.workspaceId)).find(
            ({ id }) => id === caller.testId,
        );
        if (machine === undefined) throw new TestNotFound();
        const results = await this.deps.store.listResults(caller.workspaceId, {
            testKeys: [machine.spec.key],
            limit: 50,
        });
        return {
            test: machineTestViewOf(machine, names, results),
            versions: [],
            results: results.map((result) => resultViewOf(result, names)),
        };
    }

    /** A new Landed test, active at once. */
    async create(caller: Caller & { input: CreateTestInput }): Promise<TestCase> {
        await assertEditor(this.deps, caller);
        return this.createActive(caller, caller.input.markdown, caller.input.script, 'Created');
    }

    /** Saves a new version of a Landed test's text. */
    async update(caller: Caller & { testId: string; input: UpdateTestInput }): Promise<TestCase> {
        await assertEditor(this.deps, caller);
        const test = await this.landedOf(caller.workspaceId, caller.testId);
        if (test.version !== caller.input.version) throw new TestChanged();
        const parsed = checkedTest(caller.input.markdown);
        const tests = await this.deps.store.listTests(caller.workspaceId);
        if (keyTaken(tests, parsed.spec.key, test.id)) throw new TestKeyTaken(parsed.spec.key);
        if (caller.input.markdown === test.markdown) return landedTestViewOf(test, []);
        const now = this.deps.clock.now();
        const saved: StoredTest = {
            ...test,
            spec: parsed.spec,
            markdown: caller.input.markdown,
            body: parsed.body,
            version: test.version + 1,
            updatedAt: now,
        };
        const ok = await this.deps.store.saveTest(saved, test.version, {
            testId: test.id,
            version: saved.version,
            markdown: saved.markdown,
            byName: await this.deps.people.nameOf(caller.userId),
            note: 'Edited',
            createdAt: now,
        });
        if (!ok) throw new TestChanged();
        return landedTestViewOf(saved, []);
    }

    async delete(caller: Caller & { testId: string }): Promise<void> {
        await assertEditor(this.deps, caller);
        const test = await this.landedOf(caller.workspaceId, caller.testId);
        await this.deps.store.deleteTest(caller.workspaceId, test.id);
    }

    /** Accepts a ticket's draft: it becomes active for every run. */
    async acceptDraft(caller: Caller & { testId: string }): Promise<TestCase> {
        await roleOf(this.deps, caller);
        const test = await this.landedOf(caller.workspaceId, caller.testId);
        if (test.status !== 'draft') return landedTestViewOf(test, []);
        const tests = await this.deps.store.listTests(caller.workspaceId);
        if (keyTaken(tests, test.spec.key, test.id)) throw new TestKeyTaken(test.spec.key);
        const saved: StoredTest = { ...test, status: 'active', updatedAt: this.deps.clock.now() };
        await this.deps.store.saveTest(saved, test.version, null);
        return landedTestViewOf(saved, []);
    }

    /** Rejects a ticket's draft: kept for its history, never listed or run. */
    async rejectDraft(caller: Caller & { testId: string }): Promise<TestCase> {
        await roleOf(this.deps, caller);
        const test = await this.landedOf(caller.workspaceId, caller.testId);
        if (test.status !== 'draft') return landedTestViewOf(test, []);
        const saved: StoredTest = {
            ...test,
            status: 'rejected',
            updatedAt: this.deps.clock.now(),
        };
        await this.deps.store.saveTest(saved, test.version, null);
        return landedTestViewOf(saved, []);
    }

    /** Accepts a pending revision: the test's next version. */
    async acceptRevision(caller: Caller & { revisionId: string }): Promise<TestCase> {
        await roleOf(this.deps, caller);
        if (!TestId.safeParse(caller.revisionId).success) throw new TestNotFound();
        const byName = await this.deps.people.nameOf(caller.userId);
        const revision = await this.deps.store.getRevision(caller.workspaceId, caller.revisionId);
        const saved = await applyRevision(
            this.deps,
            caller.workspaceId,
            caller.revisionId,
            byName,
            `Accepted from ${revision?.ticketKey ?? 'a ticket'}`,
        );
        return landedTestViewOf(saved, []);
    }

    async rejectRevision(caller: Caller & { revisionId: string }): Promise<void> {
        await roleOf(this.deps, caller);
        if (!TestId.safeParse(caller.revisionId).success) throw new TestNotFound();
        const revision = await this.deps.store.getRevision(caller.workspaceId, caller.revisionId);
        if (revision === null || revision.state !== 'pending') throw new TestNotFound();
        await this.deps.store.setRevisionState(revision.id, 'rejected');
    }

    /** "Copy into Landed": a machine test (and its cached script) as a new Landed test. */
    async copyMachineTest(caller: Caller & { testId: string }): Promise<TestCase> {
        await assertEditor(this.deps, caller);
        const machine = (await this.deps.store.listMachineTests(caller.workspaceId)).find(
            ({ id }) => id === caller.testId,
        );
        if (machine === undefined) throw new TestNotFound();
        const { names } = await workerNames(this.deps, caller.workspaceId);
        return this.createActive(
            caller,
            machine.markdown,
            machine.script,
            `Copied from ${names.get(machine.workerId) ?? 'a worker'}:${machine.path}`,
            machine.spec.area,
        );
    }

    /** A ticket's Tests tab: its results, its drafts and its pending revisions. */
    async ticket(caller: Caller & { ticketId: string }): Promise<TicketTests> {
        await roleOf(this.deps, caller);
        if (!TestId.safeParse(caller.ticketId).success) throw new TestNotFound();
        await promoteFinishedDrafts(this.deps, caller.workspaceId);
        const [results, tests, revisions, { names }] = await Promise.all([
            this.deps.store.listResults(caller.workspaceId, {
                ticketId: caller.ticketId,
                limit: 500,
            }),
            this.deps.store.listTests(caller.workspaceId),
            this.deps.store.pendingRevisions(caller.workspaceId, { ticketId: caller.ticketId }),
            workerNames(this.deps, caller.workspaceId),
        ]);
        const byId = new Map(tests.map((test) => [test.id, test]));
        return {
            results: results.map((result) => resultViewOf(result, names)),
            drafts: tests
                .filter((test) => test.status === 'draft' && test.ticketId === caller.ticketId)
                .map((test) => landedTestViewOf(test, [])),
            revisions: revisions.flatMap((revision) => {
                const test = byId.get(revision.testId);
                return test === undefined
                    ? []
                    : [
                          {
                              ...revisionViewOf(revision),
                              testKey: test.spec.key,
                              testTitle: test.spec.title,
                          },
                      ];
            }),
        };
    }

    /** A screenshot of a result's evidence. */
    async image(caller: Caller & { imageId: string }): Promise<{ mime: string; data: Uint8Array }> {
        await roleOf(this.deps, caller);
        if (!TestId.safeParse(caller.imageId).success) throw new TestNotFound();
        const image = await this.deps.store.getImage(caller.workspaceId, caller.imageId);
        if (image === null) throw new TestNotFound();
        return image;
    }

    /** The workspace's test environments (skills with `kind: test-environment`). */
    async environments(caller: Caller): Promise<TestEnvironmentEntry[]> {
        await roleOf(this.deps, caller);
        return this.deps.environments.list(caller.workspaceId);
    }

    private async createActive(
        caller: Caller,
        markdown: string,
        script: string | null,
        note: string,
        area?: string,
    ): Promise<TestCase> {
        const parsed = checkedTest(markdown);
        const tests = await this.deps.store.listTests(caller.workspaceId);
        if (keyTaken(tests, parsed.spec.key)) throw new TestKeyTaken(parsed.spec.key);
        const now = this.deps.clock.now();
        const test: StoredTest = {
            id: this.deps.ids.next(),
            workspaceId: caller.workspaceId,
            spec: parsed.spec.area === '' && area ? { ...parsed.spec, area } : parsed.spec,
            markdown,
            body: parsed.body,
            status: 'active',
            ticketId: null,
            ticketKey: null,
            version: 1,
            script,
            scriptUpdatedAt: script === null ? null : now,
            createdBy: caller.userId,
            createdAt: now,
            updatedAt: now,
        };
        await this.deps.store.insertTest(test, {
            testId: test.id,
            version: 1,
            markdown,
            byName: await this.deps.people.nameOf(caller.userId),
            note,
            createdAt: now,
        });
        return landedTestViewOf(test, []);
    }

    private async landedOf(workspaceId: string, testId: string): Promise<StoredTest> {
        if (!TestId.safeParse(testId).success) throw new TestNotFound();
        const test = await this.deps.store.getTest(workspaceId, testId);
        if (test === null || test.status === 'rejected') throw new TestNotFound();
        return test;
    }
}
