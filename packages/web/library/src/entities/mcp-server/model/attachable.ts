import {
    workerMcpHostsText,
    workerMcpOverallStatus,
    type McpServerList,
    type McpServerTool,
    type WorkerMcpHost,
    type WorkerMcpOverallStatus,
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
        /** Its status over the workers that have it (connected only when it is everywhere). */
        readonly status: WorkerMcpOverallStatus;
        /** Each worker that has it, with its own last check and tools. */
        readonly hosts: readonly WorkerMcpHost[];
    };
}

/** A server from workers as an attachable server. */
export const attachableOfWorker = (server: WorkerMcpServerItem): AttachableMcpServer => ({
    id: server.id,
    name: server.name,
    description: '',
    tools: server.tools,
    readOnlyTools: server.readOnlyTools,
    worker: {
        enabled: server.enabled,
        on: workerMcpHostsText(server.hosts),
        status: workerMcpOverallStatus(server.hosts),
        hosts: server.hosts,
    },
});

/**
 * Whether a server is a server from workers that no worker reports any more: never offered in
 * a picker (one already attached still shows).
 */
export const isGoneFromWorkers = (server: AttachableMcpServer): boolean =>
    server.worker !== undefined && server.worker.hosts.length === 0;

/** Every server of the list an agent may attach: the library's, then those from workers. */
export function attachableServersOf(list: McpServerList | undefined): AttachableMcpServer[] {
    if (list === undefined) return [];
    return [...list.servers, ...list.workerServers.map(attachableOfWorker)];
}
