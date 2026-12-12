import { homedir } from 'node:os';
import type { ClaudeAuthMode } from '@landed/contracts';
import { childEnv, runChild } from '../shared/child-process';

// How this worker's `claude` signs in, found once per worker process: an API key (or a cloud
// provider), which is billed per token, or a Claude subscription login (Pro/Max), which is not.
// Usage shows its costs as API-equivalent either way; this says which of the two it is. Only
// the presence of a variable and the method names `claude auth status` prints are read: never
// a key, a token or an account.

/** The variables that make `claude` use an API key or a cloud provider instead of a login. */
const API_VARIABLES = [
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_AUTH_TOKEN',
    'CLAUDE_CODE_USE_BEDROCK',
    'CLAUDE_CODE_USE_VERTEX',
    'CLAUDE_CODE_USE_FOUNDRY',
];

let found: Promise<ClaudeAuthMode> | null = null;

/** The sign-in `claude auth status --json` names, as a mode; `unknown` when unsure. */
export function authModeOfStatus(text: string): ClaudeAuthMode {
    let status: unknown;
    try {
        status = JSON.parse(text);
    } catch {
        return 'unknown';
    }
    if (typeof status !== 'object' || status === null) return 'unknown';
    const record = status as Record<string, unknown>;
    if (record['loggedIn'] === false) return 'unknown';
    const provider = typeof record['apiProvider'] === 'string' ? record['apiProvider'] : '';
    if (provider !== '' && provider !== 'firstParty') return 'apiKey';
    const method =
        typeof record['authMethod'] === 'string' ? record['authMethod'].toLowerCase() : '';
    if (method.includes('api_key') || method.includes('apikey')) return 'apiKey';
    if (
        method.includes('oauth') ||
        method.includes('claude.ai') ||
        method.includes('subscription')
    ) {
        return 'subscription';
    }
    return 'unknown';
}

async function detect(env: NodeJS.ProcessEnv, signal: AbortSignal): Promise<ClaudeAuthMode> {
    if (API_VARIABLES.some((name) => (env[name] ?? '').trim() !== '')) return 'apiKey';
    const lines: string[] = [];
    const exit = await runChild('claude', ['auth', 'status', '--json'], {
        cwd: homedir(),
        env: childEnv(),
        signal,
        timeoutMs: 15_000,
        onStdoutLine: (line) => {
            if (lines.length < 200) lines.push(line);
        },
    });
    if (exit.startError !== null) return 'unknown';
    return authModeOfStatus(lines.join('\n'));
}

/** How `claude` signs in on this worker, found on the first call and kept. */
export function claudeAuthMode(signal: AbortSignal): Promise<ClaudeAuthMode> {
    found ??= detect(process.env, signal).catch((): ClaudeAuthMode => 'unknown');
    return found;
}
