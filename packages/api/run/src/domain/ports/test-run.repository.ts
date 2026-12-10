import type { TestRun } from '../test-run/test-run.aggregate';

/** Stores test runs. */
export interface TestRunRepository {
    add(testRun: TestRun): Promise<void>;

    /** Writes its state, events, result and times. */
    save(testRun: TestRun): Promise<void>;

    /** The test run with this id; null when there is none. */
    get(testRunId: string): Promise<TestRun | null>;
}
