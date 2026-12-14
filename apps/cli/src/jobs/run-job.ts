import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { runMergeSubTicketsJob } from './merge-sub-tickets';
import { runPrStatus, runWriteRepo } from './repo-write';
import { runWriteGlobal } from './global-write';
import { runOpenFolder, runRemoveWorktree } from './ticket-folder';
import { homedir } from 'node:os';
import {
    FAILED_OUTPUT_KEY,
    isJobOver,
    JOB_HEARTBEAT_SECONDS,
    JOB_POLL_SECONDS,
    MAX_JOB_ERROR_LENGTH,
    type JobFinishInput,
    type OutputData,
    type WorkerJob,
    type WorkerJobState,
} from '@landed/contracts';
import type { SecretMask } from '../shared/secret-mask';
import { WorkerApiError, WorkerApiFailure, type WorkerApiClient } from '../worker/api-client';
import { runAgentJob } from './agent/run-agent';
import { runChatJob } from './chat/run-chat';
import { runCiPollJob } from './ci-poll';
import type { BlockRunContext } from './block-result';
import { runHttpBlock } from './http-block';
import type { JobContext, JobOutcome } from './job-context';
import { JobReporter } from './job-reporter';
import { RunLogRecorder } from './run-log-recorder';
import { claudeAuthMode } from './claude-auth';
import { ClaudeUsageMeter } from './claude-usage';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { killProcessTree, trackPid, untrackPid } from '../shared/child-process';
import {
    connectionErrorOf,
    connectServer,
    firstStartTimer,
    installsPackages,
    listServerTools,
    missingSecretMessage,
    resolveServer,
    runMcpBlock,
} from './mcp-block';
import { runPickFolder } from './pick-folder';
import { runPushJob } from './push';
import {
    runExportSkill,
    runReadItem,
    runReadSkill,
    runScanGlobal,
    runScanRepo,
} from './repo-skills';
import { runScriptBlock } from './script-block';
import { runSkillPick } from './skill-pick';
import { runWriteHelp } from './write-help';
import {
    prepareWorkspace,
    repoChangesOf,
    repoStates,
    scriptCwdOf,
    workspaceEnv,
    type RepoStates,
    type Workspace,
} from './workspace';

// Runs one claimed job to its end: the ticket's worktrees, then the agent or the block, then
// for an agent, a script or a push each repository's changes since its main branch, with a heartbeat
// every 30 s, the job's state read every 5 s (a stopped job's child is killed at
// once), and its log streamed in batches. It finishes or fails the job on Landed, unless
// Landed stopped it.

/** How many times a report is tried while Landed cannot be reached, and the longest wait. */
const REPORT_TRIES = 12;
const LONGEST_RETRY_MS = 30_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Calls `call` until it is answered, while Landed cannot be reached (2, 4 … 30 s apart). */
async function retried<T>(call: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    let waitMs = 2_000;
    for (let attempt = 1; ; attempt += 1) {
        try {
            return await call();
        } catch (error) {
            const retry =
                error instanceof WorkerApiError &&
                error.failure === WorkerApiFailure.Unavailable &&
                attempt < REPORT_TRIES &&
                !signal?.aborted;
            if (!retry) throw error;
            await sleep(waitMs);
            waitMs = Math.min(waitMs * 2, LONGEST_RETRY_MS);
        }
    }
}

/** The workspace of a job that prepares its own folders. */
const noWorkspace = (): Workspace => ({
    ticketDir: homedir(),
    repos: [],
    cwd: homedir(),
    created: false,
    dispose: async () => undefined,
});

/** Masks every text of a value sent to Landed. */
function maskedData(data: OutputData, mask: SecretMask): OutputData {
    return JSON.parse(mask.mask(JSON.stringify(data))) as OutputData;
}

export interface RunJobOptions {
    readonly api: WorkerApiClient;
    /** Aborted when the worker is stopped. */
    readonly workerStop: AbortSignal;
    readonly secrets: Readonly<Record<string, string>>;
    readonly mask: SecretMask;
}

/**
 * What the start line says after the kind: a chat job's `attempt` is the number of the message
 * in its conversation (", message 2"); anything else's is a real retry (", attempt 2").
 */
export function jobNumberOf(job: Pick<WorkerJob, 'kind' | 'attempt'>): string {
    if (job.attempt <= 1) return '';
    return job.kind === 'chat' ? `, message ${job.attempt}` : `, attempt ${job.attempt}`;
}

export async function runJob(job: WorkerJob, options: RunJobOptions): Promise<void> {
    const { api, mask } = options;
    const title =
        job.testRun === null ? `${job.ticket.key} · ${job.node.title}` : `Test · ${job.node.title}`;
    console.log(`▶ ${title} (${job.kind}${jobNumberOf(job)})`);

    const stop = new AbortController();
    let cancelled = false;
    const cancel = () => {
        if (cancelled) return;
        cancelled = true;
        stop.abort();
    };
    const onWorkerStop = () => stop.abort();
    options.workerStop.addEventListener('abort', onWorkerStop, { once: true });

    const runLog = RunLogRecorder.recordsFor(job) ? new RunLogRecorder(api, job.id, mask) : null;
    const reporter = new JobReporter(api, job.id, mask, job.ticket.key, runLog);
    // What every ticket job starts with; an agent adds its prompt once it is written.
    reporter.recordContext({ inputs: job.inputs, secrets: job.needs.secrets, prompt: null });
    reporter.start();
    const usage = new ClaudeUsageMeter({
        onChange: (live) => reporter.usage(live),
        warn: (line) => reporter.log(line),
        authMode: await claudeAuthMode(options.workerStop),
    });
    if (job.testRun?.folder !== 'none' && job.kind !== 'chat') {
        reporter.status(
            job.testRun === null ? 'Preparing the ticket branch' : 'Preparing the test',
        );
    }

    // The job's state every 5 s and a heartbeat every 30 s; either says when it was stopped.
    const onState = (state: WorkerJobState) => {
        if (state.cancelled || isJobOver(state.state)) cancel();
    };
    const onError = (error: unknown) => {
        if (error instanceof WorkerApiError && error.failure === WorkerApiFailure.JobOver) cancel();
    };
    let sinceBeat = 0;
    const watch = setInterval(() => {
        sinceBeat += JOB_POLL_SECONDS;
        const beat = sinceBeat >= JOB_HEARTBEAT_SECONDS;
        if (beat) sinceBeat = 0;
        const signal = AbortSignal.timeout(20_000);
        (beat ? api.jobHeartbeat(job.id, signal) : api.jobState(job.id, signal)).then(
            onState,
            onError,
        );
    }, JOB_POLL_SECONDS * 1000);

    let outcome: JobOutcome;
    let workspace: Workspace | undefined;
    let before: RepoStates | null = null;
    const reportsChanges =
        job.kind === 'agent' ||
        job.kind === 'script' ||
        job.kind === 'push' ||
        job.kind === 'mergeSubTickets';
    try {
        // A chat message makes no worktree: it runs in its conversation's folder, or reads
        // the project's primary repository folder as it is.
        workspace =
            job.kind === 'chat'
                ? noWorkspace()
                : await prepareWorkspace(job, (line) => reporter.log(line));
        if (workspace.report) reporter.workspace(workspace.report);
        if (reportsChanges) before = await repoStates(workspace);
        const context: JobContext = {
            api,
            reporter,
            signal: stop.signal,
            workspace,
            secrets: options.secrets,
            cancel,
            retry: (call) => retried(call, stop.signal),
            runChildJob: (child) => runJob(child, { ...options, workerStop: stop.signal }),
            mask: (text) => mask.mask(text),
            usage,
        };
        outcome = await runWork(job, context);
    } catch (error) {
        outcome = {
            kind: 'fail',
            failure: { error: error instanceof Error ? error.message : String(error) },
        };
    }
    try {
        if (workspace !== undefined && before !== null && !cancelled) {
            const changes = await repoChangesOf(workspace, before, (line) => reporter.log(line));
            outcome =
                outcome.kind === 'finish'
                    ? { kind: 'finish', finish: { ...outcome.finish, repoChanges: changes } }
                    : { kind: 'fail', failure: { ...outcome.failure, repoChanges: changes } };
        }
    } catch (error) {
        reporter.log(
            `! Could not read the repositories' changes: ${error instanceof Error ? error.message : String(error)}`,
        );
    } finally {
        clearInterval(watch);
        options.workerStop.removeEventListener('abort', onWorkerStop);
        await workspace?.dispose().catch((error: unknown) => {
            // Never fails the job: the folder is in the system's temporary folder.
            reporter.log(
                `! Could not remove the test folder (it is left in the temporary folder): ${error instanceof Error ? error.message : String(error)}`,
            );
        });
    }

    if (cancelled) {
        reporter.log('Stopped: Landed stopped this job.');
        reporter.note('warn', 'Stopped: Landed stopped this job.');
        await reporter.stop();
        console.log(`■ ${title}: stopped by Landed`);
        await reportStoppedUsage(api, job.id, usage);
        return;
    }
    if (options.workerStop.aborted) {
        outcome = { kind: 'fail', failure: { error: 'The worker was stopped while the job ran.' } };
    }

    try {
        if (outcome.kind === 'finish') {
            const finish: JobFinishInput = {
                ...outcome.finish,
                ...pricedBy(usage, outcome.finish),
                usage: usage.total(),
                data: maskedData(outcome.finish.data ?? {}, mask),
                notes: outcome.finish.notes == null ? null : mask.mask(outcome.finish.notes),
            };
            await reporter.stop();
            const answer = await retried(() =>
                api.finishJob(job.id, finish, AbortSignal.timeout(30_000)),
            );
            if (answer.accepted) {
                console.log(`✓ ${title}: ${finish.output}`);
            } else {
                console.error(
                    `✗ ${title}: Landed did not accept "${finish.output}"${answer.missingFields.length > 0 ? ` (missing ${answer.missingFields.join(', ')})` : ''}`,
                );
            }
        } else {
            const error = mask.mask(outcome.failure.error).slice(0, MAX_JOB_ERROR_LENGTH);
            reporter.log(`✗ ${error}`);
            reporter.note('error', error);
            reporter.status('Failed');
            await reporter.stop();
            await retried(() =>
                api.failJob(
                    job.id,
                    {
                        ...outcome.failure,
                        ...pricedBy(usage, outcome.failure),
                        error,
                        usage: usage.total(),
                    },
                    AbortSignal.timeout(30_000),
                ),
            );
            console.error(`✗ ${title}: ${error}`);
        }
    } catch (error) {
        if (error instanceof WorkerApiError && error.failure === WorkerApiFailure.JobOver) {
            console.log(`■ ${title}: the job was already over on Landed`);
            return;
        }
        console.error(
            `✗ ${title}: could not report the result: ${error instanceof Error ? error.message : String(error)}`,
        );
    }
}

/**
 * The job's cost and turns as Landed reports them: what the meter priced from the tokens of its
 * `claude` runs and the turns it counted (a resumed session's result may count earlier runs'
 * turns again); a job that ran no `claude` keeps what it reported itself.
 */
function pricedBy(
    usage: ClaudeUsageMeter,
    reported: { readonly costUsd?: number | null; readonly turns?: number | null },
): { costUsd: number | null; turns: number | null } {
    const live = usage.total() === null ? null : usage.live();
    return {
        costUsd: live?.costUsd ?? reported.costUsd ?? null,
        turns: live?.turns ?? reported.turns ?? null,
    };
}

/**
 * A job Landed stopped still tells what its `claude` runs used up to the stop: Landed answers
 * `JobOver` and keeps the usage in place of the one it made from the job's last progress.
 */
async function reportStoppedUsage(
    api: WorkerApiClient,
    jobId: string,
    usage: ClaudeUsageMeter,
): Promise<void> {
    const total = usage.total();
    if (total === null) return;
    try {
        await api.failJob(
            jobId,
            {
                error: 'Stopped by Landed.',
                ...pricedBy(usage, {}),
                usage: total,
            },
            AbortSignal.timeout(30_000),
        );
    } catch {
        // `JobOver` is the expected answer; a failed send leaves the record from progress.
    }
}

/** Runs the job's agent or block. */
async function runWork(job: WorkerJob, context: JobContext): Promise<JobOutcome> {
    if (job.kind === 'agent') {
        if (job.agent === null) throw new Error('The job has no agent to run.');
        return runAgentJob(context, job, job.agent);
    }
    if (job.kind === 'skillPick') return runSkillPick(context, job);
    if (job.kind === 'listTools') return listTools(job, context);
    if (job.kind === 'pickFolder') return runPickFolder(context);
    if (job.kind === 'write') return runWriteHelp(context, job);
    if (job.kind === 'chat') return runChatJob(context, job);
    if (job.kind === 'push') return runPushJob(context, job);
    if (job.kind === 'ciPoll') return runCiPollJob(context, job);
    if (job.kind === 'mergeSubTickets') return runMergeSubTicketsJob(context, job);
    if (job.kind === 'scanRepo') return runScanRepo(context, job);
    if (job.kind === 'scanGlobal') return runScanGlobal(context);
    if (job.kind === 'readSkill') return runReadSkill(context, job);
    if (job.kind === 'exportSkill') return runExportSkill(context, job);
    if (job.kind === 'writeRepo') return runWriteRepo(context, job);
    if (job.kind === 'prStatus') return runPrStatus(context, job);
    if (job.kind === 'writeGlobal') return runWriteGlobal(context, job);
    if (job.kind === 'readItem') return runReadItem(context, job);
    if (job.kind === 'removeWorktree') return runRemoveWorktree(context, job);
    if (job.kind === 'openFolder') return runOpenFolder(context, job);
    const block = job.block;
    if (block === null || block.kind !== job.kind) throw new Error('The job has no block to run.');
    const blockContext: BlockRunContext = {
        cwd:
            block.kind === 'script'
                ? scriptCwdOf(context.workspace, job.runIn)
                : context.workspace.cwd,
        env: workspaceEnv(context.workspace),
        signal: context.signal,
        secrets: context.secrets,
        log: (line) => context.reporter.log(line),
        status: (line) => context.reporter.status(line),
        onScript: (run) => context.reporter.record({ kind: 'script', ...run }),
    };
    const result =
        block.kind === 'http'
            ? await runHttpBlock(block, job.inputs, blockContext)
            : block.kind === 'mcp'
              ? await runMcpBlock(block, job.inputs, blockContext)
              : block.kind === 'script'
                ? await runScriptBlock(block, job.inputs, blockContext)
                : null;
    if (result === null) throw new Error('A sub-pipeline does not run as one job.');
    context.reporter.record({
        kind: 'result',
        at: new Date().toISOString(),
        ok: result.output !== FAILED_OUTPUT_KEY,
        output: result.output,
        costUsd: null,
        turns: null,
        message: null,
    });
    return { kind: 'finish', finish: { output: result.output, data: result.data } };
}

/** "List tools": the MCP server's tools, with their input schemas. */
export async function listTools(job: WorkerJob, context: JobContext): Promise<JobOutcome> {
    const server = job.testRun?.server ?? null;
    if (server === null) throw new Error('The job has no MCP server to list.');
    const resolved = resolveServer(server, context.secrets);
    if ('missing' in resolved) {
        return { kind: 'fail', failure: { error: missingSecretMessage(resolved.missing) } };
    }
    context.reporter.status(`Listing the tools of ${server.name}`);
    const where = server.transport === 'stdio' ? server.command : server.url;
    context.reporter.log(`→ ${server.name} (${server.transport}: ${where})`);
    if (server.transport === 'stdio' && installsPackages(server.command, server.args)) {
        context.reporter.log(
            `Installing the server's packages… (${server.command} downloads them on its first start; this can take a minute or two)`,
        );
    }
    // Waits while the server prints (a first start installs packages), up to 3 minutes.
    const timer = firstStartTimer();
    let client: Awaited<ReturnType<typeof connectServer>> | undefined;
    let transport: Transport | undefined;
    const pidOf = (): number | null =>
        transport instanceof StdioClientTransport ? transport.pid : null;
    // On time-out or stop, the server's whole process tree is ended first, while its root is
    // still there to find it by; only then is the connection aborted (which makes the SDK end
    // just the root: on Windows `cmd.exe`, leaving `uvx`/`npx` and the server running and the
    // test folder busy, EBUSY).
    const stopped = new AbortController();
    const signal = stopped.signal;
    const stop = () => {
        const pid = pidOf();
        void (typeof pid === 'number' ? killProcessTree(pid) : Promise.resolve()).finally(() =>
            stopped.abort(),
        );
    };
    const quit = AbortSignal.any([context.signal, timer.signal]);
    if (quit.aborted) stop();
    else quit.addEventListener('abort', stop, { once: true });
    try {
        client = await connectServer(server, resolved, {
            cwd: context.workspace.cwd,
            log: (line) => {
                timer.touch();
                context.reporter.log(line);
            },
            signal,
            onTransport: (started) => (transport = started),
        });
        trackPid(pidOf());
        const tools = await listServerTools(client, signal);
        context.reporter.log(
            `${server.name} has ${tools.length} tools: ${tools.map(({ name }) => name).join(', ')}`,
        );
        return { kind: 'finish', finish: { output: 'done', data: { tools } } };
    } catch (error) {
        if (context.signal.aborted) throw error;
        const timedOut = timer.signal.aborted;
        const message = connectionErrorOf(server, error, timedOut, timer.waitedSeconds());
        context.reporter.log(`✗ ${message}`);
        return { kind: 'fail', failure: { error: message } };
    } finally {
        timer.dispose();
        quit.removeEventListener('abort', stop);
        const pid = pidOf();
        untrackPid(pid);
        if (typeof pid === 'number') await killProcessTree(pid);
        await client?.close().catch(() => undefined);
    }
}
