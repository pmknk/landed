import {
    TestRunKind,
    WriteHelpInput,
    type TestRun as TestRunView,
    type WriteHelp,
} from '@landed/contracts';
import { TestRunNotFound } from '../../domain/run.errors';
import type { CancelTestRun } from '../test-runs/cancel-test-run.use-case';
import type { CreateTestRun } from '../test-runs/create-test-run.use-case';
import type { GetTestRun } from '../test-runs/get-test-run.query';

/** A field of a finished help's data, when it is text. */
const textOf = (data: TestRunView['data'], key: string): string | null => {
    const value = data?.[key];
    return typeof value === 'string' ? value : null;
};

/** A `write` test run as "Help me write" shows it; any other kind is not one. */
export function writeHelpOf(run: TestRunView): WriteHelp {
    return {
        id: run.id,
        state: run.state,
        workerId: run.workerId,
        projectId: run.projectId,
        statusLine: run.statusLine,
        text: textOf(run.data, 'text'),
        note: textOf(run.data, 'note'),
        error: run.error,
        costUsd: run.costUsd,
        durationMs: run.durationMs,
    };
}

type Member = { userId: string; workspaceId: string };

/**
 * "Help me write", for any member of the workspace: a `write` test run on a worker that is
 * online (`WorkerOffline` otherwise), in no folder of the project unless Claude may look at its
 * code. It is read and cancelled as a test run is; one of another kind answers
 * `TestRunNotFound`.
 */
export class WriteHelpUseCases {
    constructor(
        private readonly deps: {
            createTestRun: CreateTestRun;
            getTestRun: GetTestRun;
            cancelTestRun: CancelTestRun;
        },
    ) {}

    async create(input: Member & { request: WriteHelpInput }): Promise<WriteHelp> {
        const { workerId, projectId, ...write } = WriteHelpInput.parse(input.request);
        const run = await this.deps.createTestRun.execute({
            userId: input.userId,
            workspaceId: input.workspaceId,
            request: { kind: TestRunKind.enum.write, workerId, projectId, write },
        });
        return writeHelpOf(run);
    }

    async get(input: Member & { helpId: string }): Promise<WriteHelp> {
        return this.viewOf(
            await this.deps.getTestRun.execute({ ...input, testRunId: input.helpId }),
        );
    }

    async cancel(input: Member & { helpId: string }): Promise<WriteHelp> {
        await this.get(input);
        return this.viewOf(
            await this.deps.cancelTestRun.execute({ ...input, testRunId: input.helpId }),
        );
    }

    private viewOf(run: TestRunView): WriteHelp {
        if (run.kind !== TestRunKind.enum.write) throw new TestRunNotFound();
        return writeHelpOf(run);
    }
}
