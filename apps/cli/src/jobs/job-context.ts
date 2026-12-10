import type { JobFailInput, JobFinishInput, WorkerJob } from '@landed/contracts';
import type { WorkerApiClient } from '../worker/api-client';
import type { JobReporter } from './job-reporter';
import type { Workspace } from './workspace';

/** How a job ended on the worker: an output to finish with, or why it could not run. */
export type JobOutcome =
    | { readonly kind: 'finish'; readonly finish: JobFinishInput }
    | { readonly kind: 'fail'; readonly failure: JobFailInput };

/** What a job's runner works with. */
export interface JobContext {
    readonly api: WorkerApiClient;
    readonly reporter: JobReporter;
    /** Aborted when Landed stops the job or the worker is stopped. */
    readonly signal: AbortSignal;
    readonly workspace: Workspace;
    /** The worker's secrets, by name. */
    readonly secrets: Readonly<Record<string, string>>;
    /** Stops the job: Landed says it was stopped. */
    readonly cancel: () => void;
    /** Retries a call while Landed cannot be reached. */
    readonly retry: <T>(call: () => Promise<T>) => Promise<T>;
    /** Runs a job of a child run this job started (a sub-pipeline its agent called). */
    readonly runChildJob: (child: WorkerJob) => Promise<void>;
    /** Logs a value with every secret masked, as it is reported. */
    readonly mask: (text: string) => string;
}
