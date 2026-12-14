import { spawn } from 'node:child_process';
import type { WorkerSecretsInfo } from '@landed/contracts';
import { childEnv, cliMain, nodeBinary } from './runtime.js';

// "Worker secrets" in Settings → Desktop: the secrets this computer's workers read, kept by the
// bundled `landed secret` command itself, so the file, its format and its place are exactly the
// ones the workers use (`%APPDATA%\landed\secrets.json`, `~/.config/landed/secrets.json`…). A
// value goes to the command on stdin only — never on its command line, in a log or back to the
// page; only names come back.

const TIMEOUT_MS = 20_000;

/** Runs `landed secret <args>`, with `input` on stdin; resolves with its stdout. */
function landedSecret(args: readonly string[], input = ''): Promise<string> {
    return new Promise((resolve, reject) => {
        const child = spawn(nodeBinary(), [cliMain(), 'secret', ...args], {
            env: childEnv(),
            stdio: ['pipe', 'pipe', 'pipe'],
            windowsHide: true,
            timeout: TIMEOUT_MS,
        });
        let out = '';
        let err = '';
        child.stdout.setEncoding('utf8').on('data', (chunk: string) => (out += chunk));
        child.stderr.setEncoding('utf8').on('data', (chunk: string) => (err += chunk));
        child.on('error', reject);
        child.on('close', (code) => {
            if (code === 0) resolve(out);
            else {
                const line = err.trim().split('\n').pop()?.replace(/^✗\s*/, '') ?? '';
                reject(new Error(line || `landed secret ${args[0] ?? ''} failed (${code}).`));
            }
        });
        child.stdin.end(input);
    });
}

export async function listWorkerSecrets(): Promise<WorkerSecretsInfo> {
    const out = await landedSecret(['list', '--json']);
    const parsed = JSON.parse(out.trim().split('\n').pop() ?? '{}') as Partial<WorkerSecretsInfo>;
    return {
        path: typeof parsed.path === 'string' ? parsed.path : '',
        names: Array.isArray(parsed.names)
            ? parsed.names.filter((name): name is string => typeof name === 'string')
            : [],
        error: typeof parsed.error === 'string' ? parsed.error : null,
    };
}

export async function setWorkerSecret(name: string, value: string): Promise<WorkerSecretsInfo> {
    await landedSecret(['set', name], value);
    return listWorkerSecrets();
}

export async function unsetWorkerSecret(name: string): Promise<WorkerSecretsInfo> {
    await landedSecret(['unset', name]);
    return listWorkerSecrets();
}
