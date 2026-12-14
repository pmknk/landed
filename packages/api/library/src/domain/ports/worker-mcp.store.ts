import type {
    McpServerTool,
    WorkerMcpReportedServer,
    WorkerMcpScope,
    WorkerMcpSignIn,
    WorkerMcpStatus,
    WorkerMcpStatusSource,
    WorkerMcpTransport,
} from '@landed/contracts';

/** A server from workers as it is stored: never a command, URL, env value or header. */
export interface StoredWorkerMcpServer {
    readonly id: string;
    readonly workspaceId: string;
    readonly name: string;
    readonly enabledAt: Date | null;
    readonly enabledBy: string | null;
    readonly tools: readonly McpServerTool[] | null;
    readonly toolsCheckedAt: Date | null;
    readonly toolsError: string | null;
    readonly toolsErrorAt: Date | null;
    readonly listRequestedAt: Date | null;
    readonly lastSeenAt: Date;
    readonly createdAt: Date;
    readonly hosts: readonly StoredWorkerMcpHost[];
}

/** A worker that has the server. */
export interface StoredWorkerMcpHost {
    readonly workerId: string;
    readonly scope: WorkerMcpScope;
    readonly transport: WorkerMcpTransport;
    readonly seenAt: Date;
    /** When it was last checked there. */
    readonly listedAt: Date | null;
    readonly status: WorkerMcpStatus;
    readonly statusReason: string | null;
    readonly signIn: WorkerMcpSignIn | null;
    readonly statusSource: WorkerMcpStatusSource | null;
    readonly toolCount: number | null;
    /** The tools this worker's definition listed at its last check; null before one. */
    readonly tools: readonly McpServerTool[] | null;
    /** The tool names a real run on this worker saw for it; null before one. */
    readonly runTools: readonly string[] | null;
    readonly runToolsAt: Date | null;
    readonly suggestedTemplate: string | null;
}

/** The store of servers from workers and of each worker's last report. */
export interface WorkerMcpStore {
    listByWorkspace(workspaceId: string): Promise<StoredWorkerMcpServer[]>;
    get(workspaceId: string, serverId: string): Promise<StoredWorkerMcpServer | null>;
    /**
     * A worker's report: its servers become exactly `servers` (a row per new name, hosts of
     * names it no longer has removed), the tools it listed are kept on their server.
     */
    recordReport(input: {
        workspaceId: string;
        workerId: string;
        servers: readonly WorkerMcpReportedServer[];
        at: Date;
        newId: () => string;
    }): Promise<void>;
    /** Turns a server on for agents (`by` and `at`) or off (null). */
    setEnabled(serverId: string, enabled: { by: string; at: Date } | null): Promise<void>;
    /** A person asked a worker that has it to check it again (and list its tools). */
    requestList(serverId: string, at: Date): Promise<void>;
    /** A person asked every worker to check every server of the workspace again. */
    requestListAll(workspaceId: string, at: Date): Promise<void>;
    /** A person asked every worker of the workspace to read its config again. */
    requestRescan(workspaceId: string, workerIds: readonly string[], at: Date): Promise<void>;
    /** Whether a person asked this worker to read its config again since its last report. */
    rescanWanted(workerId: string): Promise<boolean>;
    /**
     * Forgets servers (their rows and any hosts): Landed's record only, never a worker's
     * Claude Code config.
     */
    forget(serverIds: readonly string[]): Promise<void>;
}
