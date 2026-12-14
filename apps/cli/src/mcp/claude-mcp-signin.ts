import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { WorkerMcpSignIn } from '@landed/contracts';

// Whether Claude Code on this machine has a browser sign-in (OAuth) stored for a remote MCP
// server. Claude Code keeps them under `mcpOAuth` in `~/.claude/.credentials.json`
// (`$CLAUDE_CONFIG_DIR/.credentials.json`) on Linux and Windows, keyed by
// `<name>|<sha256 of {type, url, headers}>`; on macOS they are in the keychain, which is NOT
// read here (reading it would print the secrets). Only an entry's KEY and its `expiresAt` are
// looked at: no token value is read into anything, logged or sent.

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** `~/.claude/.credentials.json`, or `$CLAUDE_CONFIG_DIR/.credentials.json`. */
export function claudeCredentialsPath(): string {
    const dir = process.env['CLAUDE_CONFIG_DIR'];
    return dir !== undefined && dir !== ''
        ? join(dir, '.credentials.json')
        : join(homedir(), '.claude', '.credentials.json');
}

/** The key Claude Code stores a server's sign-in under (full hash, and its 16-character form). */
export function claudeMcpOAuthKeys(name: string, definition: Readonly<Record<string, unknown>>) {
    const config = JSON.stringify({
        type: definition['type'],
        url: definition['url'],
        headers: definition['headers'] ?? {},
    });
    const hash = createHash('sha256').update(config).digest('hex');
    return [`${name}|${hash}`, `${name}|${hash.slice(0, 16)}`];
}

/** Whether Claude Code here has a sign-in stored for the server (see above). */
export async function claudeSignInOf(
    name: string,
    definition: Readonly<Record<string, unknown>>,
    now = Date.now(),
): Promise<WorkerMcpSignIn> {
    let raw: string;
    try {
        raw = await readFile(claudeCredentialsPath(), 'utf8');
    } catch {
        // No file: on macOS the keychain holds them (not read); elsewhere, no sign-in.
        return process.platform === 'darwin' ? 'unknown' : 'notSignedIn';
    }
    let store: unknown;
    try {
        store = JSON.parse(raw);
    } catch {
        return 'unknown';
    } finally {
        raw = '';
    }
    const entries = isRecord(store) ? store['mcpOAuth'] : undefined;
    store = undefined;
    if (!isRecord(entries)) return 'notSignedIn';
    const keys = claudeMcpOAuthKeys(name, definition);
    const key = Object.keys(entries).find((one) => keys.includes(one));
    if (key === undefined) {
        // An entry under the name with another hash: the definition changed since (or the hash
        // is made differently than we think) — not sure.
        return Object.keys(entries).some((one) => one.startsWith(`${name}|`))
            ? 'unknown'
            : 'notSignedIn';
    }
    const entry = entries[key];
    const expiresAt = isRecord(entry) ? entry['expiresAt'] : undefined;
    if (typeof expiresAt === 'number' && expiresAt > 0 && expiresAt < now) return 'expired';
    return 'signedIn';
}
