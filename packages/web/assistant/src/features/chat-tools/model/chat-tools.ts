import { isReadOnlyMcpFilter, type AgentMcpServer } from '@landed/contracts';
import {
    allowedToolCount,
    readOnlyToolNames,
    riskyAllowedTools,
    type AttachableMcpServer,
} from '@landed/web-library';

/** How a chat lets its agent reach a server, as the "Add MCP server" dialog offers it. */
export type ChatToolAccess = 'readOnly' | 'pick' | 'all';

/** What an attached server's chip says: its tool count and how risky its access is. */
export interface ChatToolSummary {
    /** How many tools it lets through; null when the server's tools are not known. */
    readonly count: number | null;
    /** `readOnly` (every tool only reads), `mayChange` (some may change data), `unknown`. */
    readonly access: 'readOnly' | 'mayChange' | 'unknown';
    /** The server was never tested (or its listing failed): its tools are not known. */
    readonly untested: boolean;
}

export function chatToolSummaryOf(
    attached: AgentMcpServer,
    server: AttachableMcpServer | undefined,
): ChatToolSummary {
    const untested = server === undefined || server.tools === null;
    const count = allowedToolCount(attached, server);
    if (server !== undefined && isReadOnlyMcpFilter(attached, server)) {
        return { count, access: 'readOnly', untested };
    }
    if (untested) return { count, access: 'unknown', untested };
    return {
        count,
        access: riskyAllowedTools(attached, server).length > 0 ? 'mayChange' : 'readOnly',
        untested,
    };
}

/** The filter an access choice gives, with the tools picked for "pick". */
export function filterOfAccess(
    serverId: string,
    access: ChatToolAccess,
    server: AttachableMcpServer,
    picked: readonly string[],
): AgentMcpServer {
    if (access === 'all') return { serverId, mode: 'all', tools: [] };
    if (access === 'readOnly') return { serverId, mode: 'only', tools: readOnlyToolNames(server) };
    return { serverId, mode: 'only', tools: [...picked] };
}

/** The access choice an attached filter shows as. */
export function accessOfFilter(
    attached: AgentMcpServer,
    server: AttachableMcpServer | undefined,
): ChatToolAccess {
    if (attached.mode !== 'only') return 'all';
    const readOnly = server === undefined ? [] : readOnlyToolNames(server);
    return attached.tools.length === readOnly.length &&
        readOnly.every((name) => attached.tools.includes(name))
        ? 'readOnly'
        : 'pick';
}
