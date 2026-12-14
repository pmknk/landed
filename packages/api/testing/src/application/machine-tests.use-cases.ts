import type { Clock, IdGenerator } from '@landed/kernel';
import { normalArea, parseTestMarkdown, type WorkerMachineTestsReport } from '@landed/contracts';
import type { StoredMachineTest, TestStore } from '../domain/ports/test-store';

/** The area of a machine test: its front matter's, else the folders of its path. */
function areaOf(path: string): string {
    const parts = path.split('/');
    return normalArea(parts.slice(0, -1).join('/'));
}

/**
 * A worker reported its machine tests (`~/.landed/tests/**\/*.md`, each with its cached
 * `*.spec.ts`): they replace what Landed knew of that machine. A file without an id or a title
 * is left out. Called with the worker's token, never by a person.
 */
export class RecordMachineTests {
    constructor(private readonly deps: { store: TestStore; clock: Clock; ids: IdGenerator }) {}

    async execute(input: {
        workspaceId: string;
        workerId: string;
        report: WorkerMachineTestsReport;
    }): Promise<{ recorded: number; skipped: string[] }> {
        const now = this.deps.clock.now();
        const known = new Map(
            (await this.deps.store.listMachineTests(input.workspaceId))
                .filter(({ workerId }) => workerId === input.workerId)
                .map((test) => [test.path, test.id]),
        );
        const tests: StoredMachineTest[] = [];
        const skipped: string[] = [];
        const keys = new Set<string>();
        for (const file of input.report.tests) {
            const parsed = parseTestMarkdown(file.markdown, { area: areaOf(file.path) });
            const key = parsed.spec.key.toLowerCase();
            if (parsed.spec.key === '' || parsed.spec.title === '' || keys.has(key)) {
                skipped.push(file.path);
                continue;
            }
            keys.add(key);
            tests.push({
                // A file keeps its id while its path stays, so links to it hold.
                id: known.get(file.path) ?? this.deps.ids.next(),
                workspaceId: input.workspaceId,
                workerId: input.workerId,
                path: file.path,
                spec: parsed.spec,
                markdown: file.markdown,
                body: parsed.body,
                script: file.script,
                scannedAt: now,
            });
        }
        await this.deps.store.replaceMachineTests(input.workspaceId, input.workerId, tests, now);
        return { recorded: tests.length, skipped };
    }
}
