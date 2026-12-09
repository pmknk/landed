import { hostname } from 'node:os';
import type { WorkerHost } from '@landed/contracts';
import { WorkerApiClient, WorkerApiError, WorkerApiFailure } from './api-client';
import { parseWorkerArguments, WORKER_USAGE, type WorkerConfig } from './worker-arguments';

// `landed worker`: connects this machine to a workspace with its token, says hello and then
// sends a heartbeat until Ctrl+C or SIGTERM (exit 0). A refused token exits 1; while Landed
// cannot be reached it retries, waiting 2, 4, 8 … up to 30 seconds, and says hello again
// once it is back. The token is never printed.

/** The CLI's name and version, as `main.ts` knows them. */
export interface Tool {
    readonly name: string;
    readonly version: string;
}

const FIRST_RETRY_SECONDS = 2;
const LONGEST_RETRY_SECONDS = 30;

/** Aborted on Ctrl+C or SIGTERM: ends a wait or a request in flight at once. */
const stop = new AbortController();

function onSignal(signal: NodeJS.Signals): void {
    if (stop.signal.aborted) return;
    console.log(`Received ${signal}, stopping…`);
    stop.abort();
}

/** Waits `seconds`, or less when the worker is stopped meanwhile. */
function sleep(seconds: number): Promise<void> {
    return new Promise((resolve) => {
        const done = () => {
            clearTimeout(timer);
            stop.signal.removeEventListener('abort', done);
            resolve();
        };
        const timer = setTimeout(done, seconds * 1000);
        stop.signal.addEventListener('abort', done, { once: true });
    });
}

/** Sends a heartbeat every `seconds` until the worker is stopped; throws when one fails. */
async function beat(api: WorkerApiClient, seconds: number): Promise<void> {
    for (;;) {
        await sleep(seconds);
        if (stop.signal.aborted) return;
        await api.heartbeat(stop.signal);
    }
}

/** Runs the worker until it is stopped or its token is refused; resolves with the exit code. */
async function run(config: WorkerConfig, tool: Tool): Promise<number> {
    const host: WorkerHost = {
        hostname: hostname().slice(0, 255) || 'unknown',
        os: `${process.platform} ${process.arch}`,
        version: tool.version,
    };
    const api = new WorkerApiClient(config.api, config.token, `${tool.name}/${tool.version}`);
    console.log(`Landed worker ${host.version} on ${host.hostname}, connecting to ${config.api}…`);

    let retrySeconds = FIRST_RETRY_SECONDS;
    while (!stop.signal.aborted) {
        try {
            const answer = await api.hello({ host }, stop.signal);
            console.log(`✓ Connected to ${answer.workspaceName} as "${answer.workerName}"`);
            retrySeconds = FIRST_RETRY_SECONDS;
            await beat(api, answer.heartbeatSeconds);
        } catch (error) {
            if (stop.signal.aborted) break;
            if (!(error instanceof WorkerApiError)) throw error;
            if (error.failure !== WorkerApiFailure.Unavailable) {
                console.error(`✗ ${error.message}`);
                return 1;
            }
            console.error(`${error.message}; retrying in ${retrySeconds} s`);
            await sleep(retrySeconds);
            retrySeconds = Math.min(retrySeconds * 2, LONGEST_RETRY_SECONDS);
        }
    }
    console.log('Landed worker stopped.');
    return 0;
}

/**
 * Runs `landed worker …` (argv without the `worker` word); resolves with the exit code:
 * 0 when stopped, 1 when the token is refused, 2 for a usage error.
 */
export async function runWorker(
    argv: readonly string[],
    env: Readonly<Record<string, string | undefined>>,
    tool: Tool,
): Promise<number> {
    const command = parseWorkerArguments(argv, env);
    if (command.kind === 'help') {
        process.stdout.write(WORKER_USAGE);
        return 0;
    }
    if (command.kind === 'usage-error') {
        console.error(`✗ ${command.message}`);
        console.error(`Run \`${tool.name} worker --help\` for the options.`);
        return 2;
    }
    process.once('SIGINT', onSignal);
    process.once('SIGTERM', onSignal);
    return run(command.config, tool);
}
