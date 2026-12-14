import { homedir } from 'node:os';
import { childEnv, runChild } from '../shared/child-process';

// What Claude Code itself says of its MCP servers on this machine: `claude mcp list`, the
// check its own `/mcp` makes — with its stored browser sign-ins (OAuth tokens, which it
// renews with their refresh token without a browser), its own way of starting each server and
// its own time limits. It prints one line per server:
//
//   Checking MCP server health…
//
//   playwright: cmd /c npx @playwright/mcp@latest - ✓ Connected
//   atlassian: https://mcp.atlassian.com/v1/sse (SSE) - ✓ Connected
//   linear: https://mcp.linear.app/mcp (HTTP) - ! Needs authentication
//   figma: npx figma-mcp - ✗ Failed to connect
//   jira: uvx mcp-atlassian - ⏸ Pending approval (run `claude` to approve)
//   kube: kubectl-mcp - - Not checked (folder not trusted; run `claude` here)
//
// The line holds the server's command or URL, which may carry a key: the output is read in
// memory only, line by line, and only `{name, status}` comes out of it — it is never logged,
// stored or sent. A line in a shape this does not know gives `unknown`, and the worker falls
// back to its own check.

/** How long `claude mcp list` may take: it starts every stdio server (npx…) and calls each URL. */
export const CLAUDE_MCP_LIST_TIMEOUT_MS = 120_000;

/**
 * A server's status as `claude mcp list` prints it: `connected`, `needsSignIn` ("Needs
 * authentication"), `failed` ("Failed to connect"), or a state it did not check: `pending`
 * (a `.mcp.json` server nobody approved), `notChecked` (a folder not trusted), `disabled`
 * (turned off for the folder), `unknown` (a line this does not understand).
 */
export type ClaudeMcpListStatus =
    | 'connected'
    | 'needsSignIn'
    | 'failed'
    | 'pending'
    | 'notChecked'
    | 'disabled'
    | 'unknown';

/** The status words at the end of a line (after the last " - "). */
export function statusOfText(text: string): ClaudeMcpListStatus {
    const words = text.trim().toLowerCase();
    if (words === '') return 'unknown';
    if (/needs? (authentication|auth\b|sign[- ]?in|login)|unauthori[sz]ed/.test(words)) {
        return 'needsSignIn';
    }
    if (/pending approval/.test(words)) return 'pending';
    if (/not checked|not trusted/.test(words)) return 'notChecked';
    if (/disabled/.test(words)) return 'disabled';
    if (/fail|error|✗|could not|couldn't|timed? ?out/.test(words)) return 'failed';
    if (/^[✓✔√]?\s*connected\b/.test(words)) return 'connected';
    return 'unknown';
}

/**
 * Each of `names`' status in `claude mcp list` output. A server is on a line that starts with
 * `<name>: ` and whose status is after the line's last " - ". Names that are not there are
 * left out; a name on more than one line (another scope) keeps its first.
 */
export function parseClaudeMcpList(
    output: string,
    names: readonly string[],
): Map<string, ClaudeMcpListStatus> {
    const out = new Map<string, ClaudeMcpListStatus>();
    // Longest names first: `jira-cloud: …` is not `jira`'s line, but be safe with prefixes.
    const wanted = [...new Set(names)].sort((a, b) => b.length - a.length);
    for (const raw of output.split(/\r?\n/)) {
        const line = raw.trim();
        const name = wanted.find((one) => line.startsWith(`${one}: `) || line === `${one}:`);
        if (name === undefined || out.has(name)) continue;
        const cut = line.lastIndexOf(' - ');
        out.set(name, cut < 0 ? 'unknown' : statusOfText(line.slice(cut + 3)));
    }
    return out;
}

/**
 * Runs `claude mcp list` in `folder` (a repository's folder for its project servers; the home
 * folder for the user's) and gives each of `names`' status; null when it could not run, ran
 * out of time or printed nothing this understands. Output is never logged.
 */
export async function claudeMcpList(
    folder: string | null,
    names: readonly string[],
    stop: AbortSignal,
    timeoutMs = CLAUDE_MCP_LIST_TIMEOUT_MS,
): Promise<Map<string, ClaudeMcpListStatus> | null> {
    if (names.length === 0) return new Map();
    const lines: string[] = [];
    const exit = await runChild('claude', ['mcp', 'list'], {
        cwd: folder ?? homedir(),
        env: childEnv(),
        signal: stop,
        timeoutMs,
        onStdoutLine: (line) => {
            if (lines.length < 2_000) lines.push(line);
        },
    });
    if (exit.startError !== null && exit.code === null) return null;
    if (exit.timedOut || exit.stopped) return null;
    const found = parseClaudeMcpList(lines.join('\n'), names);
    lines.length = 0;
    return found.size === 0 ? null : found;
}
