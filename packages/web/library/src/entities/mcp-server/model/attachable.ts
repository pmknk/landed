import {
    workerMcpHostsText,
    type McpServerList,
    type McpServerTool,
    type WorkerMcpServerItem,
} from '@landed/contracts';

/**
 * A server an agent may attach, as the agent editor, the cards and the map show it: a library
 * server, or a server from workers (`worker` set: whether it is enabled for agents and the
 * workers that have it). A library `McpServerItem` fits as it is.
 */
export interface AttachableMcpServer {
    readonly id: string;
    readonly name: string;
    readonly description: string;
    readonly tools: readonly McpServerTool[] | null;
    readonly readOnlyTools: readonly string[];
    readonly worker?: {
        readonly enabled: boolean;
        /** "mac-studio (user)", "mac-studio, build-box". */
        readonly on: string;
    };
}

/** A server from workers as an attachable server. */
export const attachableOfWorker = (server: WorkerMcpServerItem): AttachableMcpServer => ({
    id: server.id,
    name: server.name,
    description: '',
    tools: server.tools,
    readOnlyTools: server.readOnlyTools,
    worker: { enabled: server.enabled, on: workerMcpHostsText(server.hosts) },
});

/** Every server of the list an agent may attach: the library's, then those from workers. */
export function attachableServersOf(list: McpServerList | undefined): AttachableMcpServer[] {
    if (list === undefined) return [];
    return [...list.servers, ...list.workerServers.map(attachableOfWorker)];
}
