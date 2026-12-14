import type { McpServerTool, WorkerMcpSignIn } from '@landed/contracts';

// The last check of each Claude Code MCP server on THIS worker (`worker-mcp-sync.ts`), kept
// in memory for the runs: a run that uses a server that did not connect here says so in its
// log and in the agent's prompt, and uses this worker's own tool list.

export interface WorkerMcpCheck {
    readonly status: 'connected' | 'needsSignIn' | 'failed';
    readonly reason: string | null;
    readonly signIn: WorkerMcpSignIn | null;
    readonly tools: readonly McpServerTool[] | null;
    readonly checkedAt: Date;
}

const checks = new Map<string, WorkerMcpCheck>();

export function rememberCheck(name: string, scope: string, check: WorkerMcpCheck): void {
    checks.set(`${name}|${scope}`, check);
}

/** The last check of a server in a scope here; undefined before one. */
export function lastCheckOf(name: string, scope: string): WorkerMcpCheck | undefined {
    return checks.get(`${name}|${scope}`);
}

/** "needs browser sign-in", "failed: command not found on this worker." */
export function checkProblemText(check: WorkerMcpCheck): string {
    if (check.status === 'needsSignIn') {
        const note =
            check.signIn === 'signedIn'
                ? ' (signed in in Claude Code here, but agents cannot renew a sign-in without a browser)'
                : '';
        return `needs browser sign-in${note}`;
    }
    const reason = (check.reason ?? 'it did not start').replace(/\.$/, '');
    return `failed: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}`;
}
