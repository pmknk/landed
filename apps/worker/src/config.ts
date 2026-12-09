import { WorkerToken } from '@landed/contracts';

/** Where a person gets a worker token; every token error repeats it. */
const WHERE_TO_GET_A_TOKEN =
    'Create a worker in the Landed web app (Workers, or the onboarding) and copy its token.';

/** The API the worker talks to when `LANDED_API` is not set: a local `npm run dev:api`. */
export const DEFAULT_API = 'http://localhost:3000/api';

/** What the worker process runs with, read from its environment once at start. */
export interface WorkerConfig {
    /** The worker's token (`LANDED_TOKEN`): a secret, never printed. */
    readonly token: string;
    /** The API's base URL (`LANDED_API`), with no trailing `/`. */
    readonly api: string;
}

/** An environment the worker refuses to start with; the message is one line, never a value. */
export class ConfigError extends Error {
    override readonly name = 'ConfigError';
}

/**
 * Reads `LANDED_TOKEN` (required, a `WorkerToken`) and `LANDED_API` (an http(s) URL, by
 * default `DEFAULT_API`). Throws `ConfigError` naming the variable and what to do.
 */
export function readConfig(env: Readonly<Record<string, string | undefined>>): WorkerConfig {
    const token = env['LANDED_TOKEN']?.trim() ?? '';
    if (token === '') {
        throw new ConfigError(`LANDED_TOKEN is not set. ${WHERE_TO_GET_A_TOKEN}`);
    }
    if (!WorkerToken.safeParse(token).success) {
        throw new ConfigError(
            `LANDED_TOKEN is not a worker token (landed_wk_…). ${WHERE_TO_GET_A_TOKEN}`,
        );
    }
    const api = env['LANDED_API']?.trim() || DEFAULT_API;
    if (!URL.canParse(api) || !['http:', 'https:'].includes(new URL(api).protocol)) {
        throw new ConfigError(`LANDED_API is not an http(s) URL, e.g. ${DEFAULT_API}.`);
    }
    return { token, api: api.replace(/\/+$/, '') };
}
