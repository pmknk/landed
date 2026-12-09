import { hostname } from 'node:os';
import type { WorkerHost } from '@landed/contracts';
import packageJson from '../package.json';
import { WorkerApiClient, WorkerApiError, WorkerApiFailure } from './api-client';
import { ConfigError, readConfig, type WorkerConfig } from './config';

// The Landed worker: connects this machine to a workspace with `LANDED_TOKEN`, says hello and
// then sends a heartbeat until Ctrl+C or SIGTERM (exit 0). A refused token exits 1; while
// Landed cannot be reached it retries, waiting 2, 4, 8 … up to 30 seconds, and says hello
// again once it is back. The token is never printed.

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
async function run(config: WorkerConfig): Promise<number> {
    const host: WorkerHost = {
        hostname: hostname().slice(0, 255) || 'unknown',
        os: `${process.platform} ${process.arch}`,
        version: packageJson.version,
    };
    const api = new WorkerApiClient(
        config.api,
        config.token,
        `landed-worker/${packageJson.version}`,
    );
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

function main(): void {
    let config: WorkerConfig;
    try {
        config = readConfig(process.env);
    } catch (error) {
        if (!(error instanceof ConfigError)) throw error;
        console.error(`✗ ${error.message}`);
        process.exitCode = 1;
        return;
    }
    process.once('SIGINT', onSignal);
    process.once('SIGTERM', onSignal);
    run(config).then(
        (code) => {
            process.exitCode = code;
        },
        (error: unknown) => {
            console.error(`✗ The worker failed: ${error instanceof Error ? error.message : error}`);
            process.exitCode = 1;
        },
    );
}

main();
