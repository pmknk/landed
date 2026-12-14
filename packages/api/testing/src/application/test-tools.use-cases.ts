import type { Clock, IdGenerator } from '@landed/kernel';
import {
    CheckDataHookArgs,
    CreateTestArgs,
    GetEnvironmentArgs,
    GetTestArgs,
    ListTestsArgs,
    ReportTestResultsUpload,
    SaveTestScriptArgs,
    TestToolName,
    UpdateTestArgs,
    dataHookCheck,
    parseTestMarkdown,
    testToolsOf,
    type TestEnvironmentEntry,
    type TestEvidence,
    type TestToolAnswer,
} from '@landed/contracts';
import type { z } from 'zod';
import { TestJobNotFound } from '../domain/testing.errors';
import type {
    StoredMachineTest,
    StoredResult,
    StoredTest,
    TestStore,
} from '../domain/ports/test-store';
import type { TestEnvironments, TestJob, TestJobs } from '../domain/ports/testing-ports';
import { keyTaken } from './test-library.use-cases';
import { resultsByKey } from './test-views';

export interface TestToolsDeps {
    readonly store: TestStore;
    readonly jobs: TestJobs;
    readonly environments: TestEnvironments;
    readonly clock: Clock;
    readonly ids: IdGenerator;
}

/** The worker that calls a tool, as its token authenticated it. */
export interface TestToolCaller {
    readonly worker: { readonly workerId: string; readonly workspaceId: string };
    readonly jobId: string;
}

/** A test a job can see: a Landed one (active, or a draft of its ticket) or one of its worker's. */
type Visible =
    | { readonly kind: 'landed'; readonly test: StoredTest; readonly revised: string | null }
    | { readonly kind: 'machine'; readonly test: StoredMachineTest };

const keyOf = (visible: Visible) => visible.test.spec.key;

const refused = (text: string): TestToolAnswer => ({ text, isError: true, machineWrite: null });
const answer = (value: unknown): TestToolAnswer => ({
    text: typeof value === 'string' ? value : JSON.stringify(value, null, 1),
    isError: false,
    machineWrite: null,
});

/** Why arguments are refused, in words the agent reads. */
function problemOf(tool: string, error: z.ZodError): TestToolAnswer {
    const lines = error.issues.slice(0, 6).map((issue) => {
        const path = issue.path.join('.') || 'input';
        return `- ${path}: ${issue.message}`;
    });
    return refused(`${tool} was not done; fix these and call again:\n${lines.join('\n')}`);
}

/** The path a new machine test gets under `~/.landed/tests`: its area's folder and its id. */
const machinePathOf = (area: string, key: string): string =>
    `${area === '' ? '' : `${area}/`}${key}.md`;

/** A machine test's cached script's path: next to it, `.spec.ts`. */
const scriptPathOf = (path: string): string => path.replace(/\.md$/i, '') + '.spec.ts';

/**
 * The Landed test tools of a running job (contracts `testing/test-tools.ts`), for the worker
 * that runs it: only a running job of the calling worker may call (`TestJobNotFound`), and only
 * the tools its tests permission gives. Inside a ticket, a new test is a draft of the ticket and
 * a change of an active test a pending revision. A data hook that changes data is refused on an
 * environment that forbids changes, and its command is never handed out there.
 */
export class TestTools {
    constructor(private readonly deps: TestToolsDeps) {}

    async call(caller: TestToolCaller, tool: string, args: unknown): Promise<TestToolAnswer> {
        const job = await this.deps.jobs.runningJobOf(caller.worker, caller.jobId);
        if (job === null) throw new TestJobNotFound();
        const name = TestToolName.safeParse(tool);
        if (!name.success) return refused(`There is no test tool ${tool}.`);
        if (!testToolsOf(job.access).includes(name.data)) {
            return refused(
                `${name.data} is not allowed in this step: its tests permission is "${job.access}".`,
            );
        }
        switch (name.data) {
            case 'list_tests':
                return this.listTests(job, args);
            case 'get_test':
                return this.getTest(job, args);
            case 'list_environments':
                return this.listEnvironments(job);
            case 'get_environment':
                return this.getEnvironment(job, args);
            case 'check_data_hook':
                return this.checkDataHook(job, args);
            case 'create_test':
                return this.createTest(job, args);
            case 'update_test':
                return this.updateTest(job, args);
            case 'save_test_script':
                return this.saveScript(job, args);
            case 'report_test_results':
                return this.report(job, args);
        }
    }

    /** The tests the job can see; inside a ticket, its drafts and revisions too. */
    private async visible(job: TestJob): Promise<Visible[]> {
        const [tests, machine, revisions] = await Promise.all([
            this.deps.store.listTests(job.workspaceId),
            this.deps.store.listMachineTests(job.workspaceId),
            job.ticket === null
                ? Promise.resolve([])
                : this.deps.store.pendingRevisions(job.workspaceId, { ticketId: job.ticket.id }),
        ]);
        const ticketId = job.ticket?.id ?? null;
        return [
            ...tests
                .filter(
                    (test) =>
                        test.status === 'active' ||
                        (test.status === 'draft' &&
                            ticketId !== null &&
                            test.ticketId === ticketId),
                )
                .map(
                    (test): Visible => ({
                        kind: 'landed',
                        test,
                        revised:
                            revisions.find(({ testId }) => testId === test.id)?.markdown ?? null,
                    }),
                ),
            ...machine
                .filter((test) => test.workerId === job.workerId)
                .map((test): Visible => ({ kind: 'machine', test })),
        ];
    }

    private async find(job: TestJob, id: string): Promise<Visible | undefined> {
        const wanted = id.trim().toLowerCase();
        const all = await this.visible(job);
        return (
            all.find((one) => keyOf(one).toLowerCase() === wanted) ??
            all.find((one) => one.test.id === id.trim())
        );
    }

    private async listTests(job: TestJob, args: unknown): Promise<TestToolAnswer> {
        const parsed = ListTestsArgs.safeParse(args ?? {});
        if (!parsed.success) return problemOf('list_tests', parsed.error);
        const filter = parsed.data;
        const all = await this.visible(job);
        const results = resultsByKey(
            await this.deps.store.listResults(job.workspaceId, {
                testKeys: all.map(keyOf),
                limit: 2000,
            }),
        );
        const text = filter.text?.toLowerCase() ?? '';
        const ticket = filter.ticket?.toLowerCase() ?? '';
        const listed = all.filter(({ test }) => {
            const spec = test.spec;
            if (filter.area && !spec.area.toLowerCase().startsWith(filter.area.toLowerCase()))
                return false;
            if (
                filter.tag &&
                !spec.tags.some((tag) => tag.toLowerCase() === filter.tag?.toLowerCase())
            )
                return false;
            if (ticket !== '' && !spec.linked.some((key) => key.toLowerCase() === ticket))
                return false;
            if (
                text !== '' &&
                !`${spec.key} ${spec.title} ${spec.area} ${test.body}`.toLowerCase().includes(text)
            )
                return false;
            return true;
        });
        return answer({
            tests: listed.map((one) => {
                const spec = one.test.spec;
                const last = new Map<string, StoredResult>();
                for (const result of results.get(spec.key.toLowerCase()) ?? []) {
                    if (!last.has(result.environment)) last.set(result.environment, result);
                }
                return {
                    id: spec.key,
                    title: spec.title,
                    area: spec.area,
                    tags: spec.tags,
                    linked: spec.linked,
                    projects: spec.projects,
                    needs: spec.needs,
                    setup: spec.setup,
                    code: spec.code,
                    source: one.kind === 'landed' ? 'landed' : 'machine',
                    status: one.kind === 'landed' ? one.test.status : 'active',
                    ...(one.kind === 'landed' && one.revised !== null
                        ? { pendingRevision: true }
                        : {}),
                    script: one.test.script !== null,
                    lastResults: [...last.values()].map(({ environment, status, createdAt }) => ({
                        environment,
                        status,
                        at: createdAt.toISOString(),
                    })),
                };
            }),
            note: 'Machine tests run only on this worker. Open one with get_test.',
        });
    }

    private async getTest(job: TestJob, args: unknown): Promise<TestToolAnswer> {
        const parsed = GetTestArgs.safeParse(args ?? {});
        if (!parsed.success) return problemOf('get_test', parsed.error);
        const found = await this.find(job, parsed.data.id);
        if (found === undefined) {
            return refused(`There is no test ${parsed.data.id} here. Use list_tests to find one.`);
        }
        const results = await this.deps.store.listResults(job.workspaceId, {
            testKeys: [keyOf(found)],
            limit: 5,
        });
        return answer({
            id: keyOf(found),
            source: found.kind,
            status: found.kind === 'landed' ? found.test.status : 'active',
            ...(found.kind === 'machine' ? { path: `~/.landed/tests/${found.test.path}` } : {}),
            markdown:
                found.kind === 'landed'
                    ? (found.revised ?? found.test.markdown)
                    : found.test.markdown,
            ...(found.kind === 'landed' && found.revised !== null
                ? { note: "This is the ticket's pending revision of the test." }
                : {}),
            script: found.test.script,
            recentResults: results.map((result) => ({
                environment: result.environment,
                status: result.status,
                mode: result.mode,
                verdict: result.verdict,
                at: result.createdAt.toISOString(),
                failedChecks: result.evidence
                    .filter((item) => item.passed === false)
                    .map(({ check, type, detail }) => ({ check, type, detail })),
            })),
        });
    }

    private async environmentsOf(job: TestJob): Promise<TestEnvironmentEntry[]> {
        const all = await this.deps.environments.list(job.workspaceId);
        // A machine's environment is usable only on that worker; others are listed for info.
        return all;
    }

    private async listEnvironments(job: TestJob): Promise<TestToolAnswer> {
        const all = await this.environmentsOf(job);
        return answer({
            environments: all.map((env) => ({
                name: env.name,
                place: env.place,
                url: env.url,
                start: env.start || null,
                dbChanges: env.dbChanges,
                secrets: env.secrets,
                roles: env.logins.map(({ role }) => role),
                hooks: env.hooks.map(({ name, kind, changesData }) => ({
                    name,
                    kind,
                    changesData,
                    allowed: !changesData || env.dbChanges === 'allowed',
                })),
            })),
            note: 'Open one with get_environment for its sign-in steps. Call check_data_hook before running any data hook.',
        });
    }

    private async getEnvironment(job: TestJob, args: unknown): Promise<TestToolAnswer> {
        const parsed = GetEnvironmentArgs.safeParse(args ?? {});
        if (!parsed.success) return problemOf('get_environment', parsed.error);
        const env = await this.environmentNamed(job, parsed.data.name, parsed.data.place);
        if (env === undefined) {
            return refused(
                `There is no test environment ${parsed.data.name}. Use list_environments.`,
            );
        }
        return answer({
            ...env,
            hooks: env.hooks.map(({ name, kind, changesData }) => ({
                name,
                kind,
                changesData,
                allowed: !changesData || env.dbChanges === 'allowed',
            })),
            note: `Secrets are worker secrets by name (${env.secrets.join(', ') || 'none'}): read them from the environment variables of the same name, never print them. Get a hook's command from check_data_hook.`,
        });
    }

    private async environmentNamed(
        job: TestJob,
        name: string,
        place?: string,
    ): Promise<TestEnvironmentEntry | undefined> {
        const all = await this.environmentsOf(job);
        const named = all.filter((env) => env.name.toLowerCase() === name.trim().toLowerCase());
        return (
            named.find((env) => place !== undefined && env.place === place) ??
            named.find((env) => env.place === 'landed') ??
            named[0]
        );
    }

    private async checkDataHook(job: TestJob, args: unknown): Promise<TestToolAnswer> {
        const parsed = CheckDataHookArgs.safeParse(args ?? {});
        if (!parsed.success) return problemOf('check_data_hook', parsed.error);
        const env = await this.environmentNamed(job, parsed.data.environment);
        if (env === undefined) {
            return refused(`There is no test environment ${parsed.data.environment}.`);
        }
        const check = dataHookCheck(env, parsed.data.hook);
        if (!check.allowed) return refused(check.reason);
        return answer({
            allowed: true,
            hook: check.hook.name,
            kind: check.hook.kind,
            changesData: check.hook.changesData,
            command: check.hook.command,
            note: 'Run it as written; secrets by their names from the environment variables.',
        });
    }

    private async createTest(job: TestJob, args: unknown): Promise<TestToolAnswer> {
        const parsed = CreateTestArgs.safeParse(args ?? {});
        if (!parsed.success) return problemOf('create_test', parsed.error);
        const test = parseTestMarkdown(parsed.data.markdown);
        if (test.problems.length > 0) {
            return refused(`create_test was not done: ${test.problems.join(' ')}`);
        }
        const tests = await this.deps.store.listTests(job.workspaceId);
        if (parsed.data.place === 'machine') {
            if (job.ticket !== null) {
                return refused(
                    'Inside a ticket a new test is a Landed draft of the ticket: call create_test with place "landed".',
                );
            }
            return {
                text: `Wrote ${test.spec.key} to ~/.landed/tests/${machinePathOf(test.spec.area, test.spec.key)} on this worker.`,
                isError: false,
                machineWrite: {
                    path: machinePathOf(test.spec.area, test.spec.key),
                    markdown: parsed.data.markdown,
                    script: null,
                },
            };
        }
        if (keyTaken(tests, test.spec.key)) {
            return refused(
                `A test ${test.spec.key} exists already: change it with update_test, or pick another id.`,
            );
        }
        const now = this.deps.clock.now();
        const ticket = job.ticket;
        const stored: StoredTest = {
            id: this.deps.ids.next(),
            workspaceId: job.workspaceId,
            spec: test.spec,
            markdown: parsed.data.markdown,
            body: test.body,
            status: ticket === null ? 'active' : 'draft',
            ticketId: ticket?.id ?? null,
            ticketKey: ticket?.key ?? null,
            version: 1,
            script: null,
            scriptUpdatedAt: null,
            createdBy: job.userId,
            createdAt: now,
            updatedAt: now,
        };
        await this.deps.store.insertTest(stored, {
            testId: stored.id,
            version: 1,
            markdown: stored.markdown,
            byName: this.authorOf(job),
            note: ticket === null ? 'Written by an agent' : `Draft of ${ticket.key}`,
            createdAt: now,
        });
        return answer(
            ticket === null
                ? `Created ${test.spec.key}.`
                : `Created ${test.spec.key} as a draft of ${ticket.key}: it is used in this ticket now, and for every run once the ticket is done or a person accepts it. Run it once to confirm it can be executed.`,
        );
    }

    private async updateTest(job: TestJob, args: unknown): Promise<TestToolAnswer> {
        const parsed = UpdateTestArgs.safeParse(args ?? {});
        if (!parsed.success) return problemOf('update_test', parsed.error);
        const found = await this.find(job, parsed.data.id);
        if (found === undefined) return refused(`There is no test ${parsed.data.id} here.`);
        const test = parseTestMarkdown(parsed.data.markdown);
        if (test.problems.length > 0) {
            return refused(`update_test was not done: ${test.problems.join(' ')}`);
        }
        if (test.spec.key.toLowerCase() !== keyOf(found).toLowerCase()) {
            return refused(
                `update_test keeps the id: the front matter must say id: ${keyOf(found)}.`,
            );
        }
        if (found.kind === 'machine') {
            return {
                text: `Updated ${keyOf(found)} in ~/.landed/tests/${found.test.path}.`,
                isError: false,
                machineWrite: {
                    path: found.test.path,
                    markdown: parsed.data.markdown,
                    script: null,
                },
            };
        }
        const now = this.deps.clock.now();
        const stored = found.test;
        const ticket = job.ticket;
        if (ticket !== null && stored.status === 'active') {
            // Another ticket's change of the test waits for a person; this ticket's earlier
            // revision is replaced.
            const earlier = await this.deps.store.pendingRevisions(job.workspaceId, {
                ticketId: ticket.id,
            });
            for (const one of earlier.filter(({ testId }) => testId === stored.id)) {
                await this.deps.store.setRevisionState(one.id, 'rejected');
            }
            await this.deps.store.insertRevision({
                id: this.deps.ids.next(),
                workspaceId: job.workspaceId,
                testId: stored.id,
                ticketId: ticket.id,
                ticketKey: ticket.key,
                markdown: parsed.data.markdown,
                baseMarkdown: stored.markdown,
                baseVersion: stored.version,
                authorName: this.authorOf(job),
                state: 'pending',
                createdAt: now,
            });
            return answer(
                `Saved your change of ${stored.spec.key} as a pending revision of ${ticket.key}: this ticket's runs use it; it replaces the test once a person accepts it or the ticket is done.`,
            );
        }
        const saved: StoredTest = {
            ...stored,
            spec: test.spec,
            markdown: parsed.data.markdown,
            body: test.body,
            version: stored.version + 1,
            updatedAt: now,
        };
        await this.deps.store.saveTest(saved, stored.version, {
            testId: stored.id,
            version: saved.version,
            markdown: saved.markdown,
            byName: this.authorOf(job),
            note: ticket === null ? 'Changed by an agent' : `Draft of ${ticket.key}`,
            createdAt: now,
        });
        return answer(`Updated ${stored.spec.key} (version ${saved.version}).`);
    }

    private async saveScript(job: TestJob, args: unknown): Promise<TestToolAnswer> {
        const parsed = SaveTestScriptArgs.safeParse(args ?? {});
        if (!parsed.success) return problemOf('save_test_script', parsed.error);
        const found = await this.find(job, parsed.data.id);
        if (found === undefined) return refused(`There is no test ${parsed.data.id} here.`);
        if (found.kind === 'machine') {
            return {
                text: `Cached the script of ${keyOf(found)} next to it on this worker.`,
                isError: false,
                machineWrite: {
                    path: scriptPathOf(found.test.path),
                    markdown: null,
                    script: parsed.data.script,
                },
            };
        }
        const now = this.deps.clock.now();
        const stored = found.test;
        await this.deps.store.saveTest(
            { ...stored, script: parsed.data.script, scriptUpdatedAt: now, updatedAt: now },
            stored.version,
            null,
        );
        return answer(
            `Cached the Playwright script of ${stored.spec.key}; later runs try it first.`,
        );
    }

    private async report(job: TestJob, args: unknown): Promise<TestToolAnswer> {
        const parsed = ReportTestResultsUpload.safeParse(args ?? {});
        if (!parsed.success) return problemOf('report_test_results', parsed.error);
        const upload = parsed.data;
        const now = this.deps.clock.now();
        const imageIds: string[] = [];
        for (const image of upload.uploads) {
            const id = this.deps.ids.next();
            await this.deps.store.insertImage({
                id,
                workspaceId: job.workspaceId,
                mime: image.mime,
                data: Buffer.from(image.data, 'base64'),
                createdAt: now,
            });
            imageIds.push(id);
        }
        const all = await this.visible(job);
        const unknown: string[] = [];
        const results: StoredResult[] = [];
        for (const one of upload.results) {
            const found = all.find(
                (visible) => keyOf(visible).toLowerCase() === one.id.toLowerCase(),
            );
            if (found === undefined) {
                unknown.push(one.id);
                continue;
            }
            const evidence: TestEvidence[] = one.evidence.map((item) => ({
                check: item.check,
                type: item.type,
                detail: item.detail,
                passed: item.passed ?? null,
                imageId: item.upload === null ? null : (imageIds[item.upload] ?? null),
            }));
            results.push({
                id: this.deps.ids.next(),
                workspaceId: job.workspaceId,
                testKey: keyOf(found),
                testId: found.kind === 'landed' ? found.test.id : null,
                title: found.test.spec.title,
                source: found.kind === 'landed' ? 'landed' : 'machine',
                environment: upload.environment,
                status: one.status,
                mode: one.mode,
                reason: one.reason,
                evidence,
                verdict: one.status === 'failed' ? (one.verdict ?? null) : null,
                durationMs: one.durationMs ?? null,
                costUsd: one.costUsd ?? null,
                workerId: job.workerId,
                ticketId: job.ticket?.id ?? null,
                ticketKey: job.ticket?.key ?? null,
                stepTitle: job.stepTitle,
                jobId: job.id,
                createdAt: now,
            });
        }
        await this.deps.store.insertResults(results);
        const count = (status: string) => results.filter((r) => r.status === status).length;
        const summary = `Recorded ${results.length} result${results.length === 1 ? '' : 's'} on ${upload.environment}: ${count('passed')} passed, ${count('failed')} failed, ${results.length - count('passed') - count('failed')} other.`;
        if (unknown.length > 0) {
            return {
                text: `${summary} Not recorded, no such test here: ${unknown.join(', ')}. Use the ids list_tests gives.`,
                isError: results.length === 0 && upload.results.length > 0,
                machineWrite: null,
            };
        }
        return answer(summary);
    }

    private authorOf(job: TestJob): string | null {
        if (job.agentName === null) return null;
        return job.stepTitle === null ? job.agentName : `${job.agentName} (${job.stepTitle})`;
    }
}
