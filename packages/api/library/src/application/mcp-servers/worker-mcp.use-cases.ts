import type { Clock, IdGenerator } from '@landed/kernel';
import {
    McpServerId,
    WORKER_MCP_FORGET_AFTER_DAYS,
    type ForgetWorkerMcpServersResult,
    type McpServerTool,
    type WorkerMcpReport,
    type WorkerMcpRequests,
    type WorkerMcpServerItem,
} from '@landed/contracts';
import {
    McpServerNotFound,
    WorkerMcpServerInUse,
    WorkerMcpServerStillReported,
} from '../../domain/library.errors';
import type { AgentRepository } from '../../domain/ports/agent.repository';
import type { People } from '../../domain/ports/people';
import type { StoredWorkerMcpServer, WorkerMcpStore } from '../../domain/ports/worker-mcp.store';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor } from '../access/library-access';

// MCP servers from workers (contracts `library/worker-mcp.schema.ts`): what workers report of
// their machine's Claude Code MCP config (names, scopes, transports, listed tools — never a
// command, URL, env value or header), turned on for agents by an Owner or an Admin.

/** The workspace's workers, as the library reads them from the worker context. */
export interface LibraryWorkers {
    list(workspaceId: string): Promise<readonly { id: string; name: string; online: boolean }[]>;
}

/** The repositories cloned on a worker, as the library reads them from the project context. */
export interface LibraryRepositoryFolders {
    on(workspaceId: string, workerId: string): Promise<readonly { key: string; folder: string }[]>;
}

const notFound = () => new McpServerNotFound();

/** The servers from workers as the web app reads them, with worker and person names. */
export class WorkerMcpViews {
    constructor(
        private readonly deps: {
            readonly store: WorkerMcpStore;
            readonly workers: LibraryWorkers;
            readonly people: People;
        },
    ) {}

    async list(workspaceId: string): Promise<WorkerMcpServerItem[]> {
        const [servers, workers] = await Promise.all([
            this.deps.store.listByWorkspace(workspaceId),
            this.deps.workers.list(workspaceId),
        ]);
        const names = new Map(workers.map(({ id, name }) => [id, name]));
        const people = new Map<string, string | null>();
        for (const by of new Set(servers.flatMap(({ enabledBy }) => enabledBy ?? []))) {
            people.set(by, await this.deps.people.nameOf(by));
        }
        return servers.map((server) => viewOf(server, names, people));
    }

    async get(workspaceId: string, serverId: string): Promise<WorkerMcpServerItem> {
        const item = (await this.list(workspaceId)).find(({ id }) => id === serverId);
        if (item === undefined) throw notFound();
        return item;
    }
}

function viewOf(
    server: StoredWorkerMcpServer,
    workerNames: ReadonlyMap<string, string>,
    people: ReadonlyMap<string, string | null>,
): WorkerMcpServerItem {
    // A deleted worker's hosts are left out. A host is being checked when a Re-check (or a
    // refresh) was asked for after its last check.
    const asked = server.listRequestedAt?.getTime() ?? 0;
    const hosts = server.hosts.flatMap((host) => {
        const workerName = workerNames.get(host.workerId);
        return workerName === undefined
            ? []
            : [
                  {
                      workerId: host.workerId,
                      workerName,
                      scope: host.scope,
                      transport: host.transport,
                      seenAt: host.seenAt.toISOString(),
                      status: host.status,
                      statusReason: host.statusReason,
                      signIn: host.signIn,
                      statusSource: host.statusSource,
                      toolCount: host.status === 'connected' ? host.toolCount : null,
                      tools: host.tools === null ? null : [...host.tools],
                      runTools: host.runTools === null ? null : [...host.runTools],
                      runToolsAt: host.runToolsAt?.toISOString() ?? null,
                      checkedAt: host.listedAt?.toISOString() ?? null,
                      checking: asked > (host.listedAt?.getTime() ?? 0),
                      suggestedTemplate: host.suggestedTemplate,
                  },
              ];
    });
    const lastListed = Math.max(
        server.toolsCheckedAt?.getTime() ?? 0,
        server.toolsErrorAt?.getTime() ?? 0,
    );
    return {
        id: server.id,
        name: server.name,
        enabled: server.enabledAt !== null,
        enabledBy: server.enabledBy === null ? null : (people.get(server.enabledBy) ?? null),
        enabledAt: server.enabledAt?.toISOString() ?? null,
        hosts,
        lastSeenAt: server.lastSeenAt.toISOString(),
        tools: toolsOnAnyWorker(server, hosts),
        toolsCheckedAt: server.toolsCheckedAt?.toISOString() ?? null,
        toolsError: server.toolsError,
        toolsPending:
            server.listRequestedAt !== null &&
            server.listRequestedAt.getTime() > lastListed &&
            hosts.length > 0,
        readOnlyTools: [],
    };
}

/**
 * Every tool any worker's definition listed (each worker's own last list), by name; the server's
 * last list when no worker has one (a worker left); else the tools real runs saw (names only:
 * a server that signs in through Claude Code, which the worker cannot list itself).
 */
function toolsOnAnyWorker(
    server: StoredWorkerMcpServer,
    hosts: readonly {
        tools: readonly McpServerTool[] | null;
        runTools: readonly string[] | null;
    }[],
): McpServerTool[] | null {
    const lists = hosts.flatMap(({ tools }) => (tools === null ? [] : [tools]));
    if (lists.length === 0 && server.tools !== null) return [...server.tools];
    if (lists.length === 0) {
        const seen = [...new Set(hosts.flatMap(({ runTools }) => runTools ?? []))];
        return seen.length === 0
            ? null
            : seen.map((name) => ({ name, description: '', annotations: null }));
    }
    const byName = new Map<string, McpServerTool>();
    for (const tool of lists.flat()) if (!byName.has(tool.name)) byName.set(tool.name, tool);
    return [...byName.values()];
}

async function serverOf(
    store: WorkerMcpStore,
    input: { workspaceId: string; serverId: string },
): Promise<StoredWorkerMcpServer> {
    if (!McpServerId.safeParse(input.serverId).success) throw notFound();
    const server = await store.get(input.workspaceId, input.serverId);
    if (server === null) throw notFound();
    return server;
}

interface EditDeps {
    readonly store: WorkerMcpStore;
    readonly workspaces: Workspaces;
    readonly views: WorkerMcpViews;
    readonly clock: Clock;
}

/**
 * An Owner or an Admin turns a server from workers on for agents (recorded with who and when;
 * a worker that has it is asked to list its tools when they are not known) or off. Agents that
 * attach a server turned off keep it, and their runs fail with a clear error until it is on.
 */
export class SetWorkerMcpServerEnabled {
    constructor(private readonly deps: EditDeps) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        serverId: string;
        enabled: boolean;
    }): Promise<WorkerMcpServerItem> {
        await assertEditor(this.deps.workspaces, input, notFound);
        const server = await serverOf(this.deps.store, input);
        const now = this.deps.clock.now();
        if (input.enabled && server.enabledAt === null) {
            await this.deps.store.setEnabled(server.id, { by: input.userId, at: now });
            if (server.tools === null) await this.deps.store.requestList(server.id, now);
        } else if (!input.enabled && server.enabledAt !== null) {
            await this.deps.store.setEnabled(server.id, null);
        }
        return this.deps.views.get(input.workspaceId, server.id);
    }
}

/** An Owner or an Admin asks the workers that have the server to check it again (Re-check). */
export class RequestWorkerMcpToolList {
    constructor(private readonly deps: EditDeps) {}

    async execute(input: { userId: string; workspaceId: string; serverId: string }): Promise<void> {
        await assertEditor(this.deps.workspaces, input, notFound);
        const server = await serverOf(this.deps.store, input);
        await this.deps.store.requestList(server.id, this.deps.clock.now());
    }
}

/** An Owner or an Admin asks every worker to read its Claude Code MCP config again. */
export class RefreshWorkerMcpServers {
    constructor(
        private readonly deps: {
            readonly store: WorkerMcpStore;
            readonly workspaces: Workspaces;
            readonly workers: LibraryWorkers;
            readonly clock: Clock;
        },
    ) {}

    async execute(input: { userId: string; workspaceId: string }): Promise<void> {
        await assertEditor(this.deps.workspaces, input, notFound);
        const workers = await this.deps.workers.list(input.workspaceId);
        const now = this.deps.clock.now();
        await this.deps.store.requestRescan(
            input.workspaceId,
            workers.map(({ id }) => id),
            now,
        );
        // Every server is checked again with the new read.
        await this.deps.store.requestListAll(input.workspaceId, now);
    }
}

/**
 * A worker asks what Landed wants of it: the repositories cloned on it (whose project scope it
 * reads), whether to read its config again, and the servers whose tools to list — asked for
 * since this worker last listed them.
 */
export class WorkerMcpRequestsFor {
    constructor(
        private readonly deps: {
            readonly store: WorkerMcpStore;
            readonly repositories: LibraryRepositoryFolders;
        },
    ) {}

    async execute(input: { workspaceId: string; workerId: string }): Promise<WorkerMcpRequests> {
        const [repositories, servers, rescan] = await Promise.all([
            this.deps.repositories.on(input.workspaceId, input.workerId),
            this.deps.store.listByWorkspace(input.workspaceId),
            this.deps.store.rescanWanted(input.workerId),
        ]);
        const listTools = servers.flatMap((server) => {
            const hosts = server.hosts.filter(({ workerId }) => workerId === input.workerId);
            if (hosts.length === 0 || server.listRequestedAt === null) return [];
            const listedAt = Math.max(...hosts.map(({ listedAt }) => listedAt?.getTime() ?? 0));
            return server.listRequestedAt.getTime() > listedAt ? [server.name] : [];
        });
        return { repositories: [...repositories], rescan, listTools };
    }
}

/** Whether a server still has a host on a worker of the workspace (a deleted one's don't count). */
const reportedBy = (server: StoredWorkerMcpServer, workerIds: ReadonlySet<string>): boolean =>
    server.hosts.some(({ workerId }) => workerIds.has(workerId));

/** The agents that attach a server, by name. */
async function agentsAttaching(
    agents: AgentRepository,
    workspaceId: string,
    serverId: string,
): Promise<string[]> {
    return (await agents.listByWorkspace(workspaceId))
        .filter((agent) => agent.usesMcpServer(serverId))
        .map((agent) => agent.settings.name);
}

interface ForgetDeps {
    readonly store: WorkerMcpStore;
    readonly workspaces: Workspaces;
    readonly workers: LibraryWorkers;
    readonly agents: AgentRepository;
}

/**
 * An Owner or an Admin forgets a server no worker reports any more ("Forget"): Landed's record
 * of it goes; no worker's Claude Code config is touched. Refused while a worker still reports it
 * (it would come back) or an agent still attaches it.
 */
export class ForgetWorkerMcpServer {
    constructor(private readonly deps: ForgetDeps) {}

    async execute(input: { userId: string; workspaceId: string; serverId: string }): Promise<void> {
        await assertEditor(this.deps.workspaces, input, notFound);
        const server = await serverOf(this.deps.store, input);
        const workers = await this.deps.workers.list(input.workspaceId);
        if (reportedBy(server, new Set(workers.map(({ id }) => id)))) {
            throw new WorkerMcpServerStillReported();
        }
        const using = await agentsAttaching(this.deps.agents, input.workspaceId, server.id);
        if (using.length > 0) throw new WorkerMcpServerInUse(using);
        await this.deps.store.forget([server.id]);
    }
}

/** "Forget all": every server no worker reports, but those an agent still attaches. */
export class ForgetGoneWorkerMcpServers {
    constructor(private readonly deps: ForgetDeps) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
    }): Promise<ForgetWorkerMcpServersResult> {
        await assertEditor(this.deps.workspaces, input, notFound);
        const [servers, workers, agents] = await Promise.all([
            this.deps.store.listByWorkspace(input.workspaceId),
            this.deps.workers.list(input.workspaceId),
            this.deps.agents.listByWorkspace(input.workspaceId),
        ]);
        const workerIds = new Set(workers.map(({ id }) => id));
        const gone = servers.filter((server) => !reportedBy(server, workerIds));
        const inUse = gone.filter((server) =>
            agents.some((agent) => agent.usesMcpServer(server.id)),
        );
        const forget = gone.filter((server) => !inUse.includes(server));
        await this.deps.store.forget(forget.map(({ id }) => id));
        return { forgotten: forget.length, keptInUse: inUse.length };
    }
}

/** A worker's report of its Claude Code MCP config. */
export class RecordWorkerMcpReport {
    constructor(
        private readonly deps: {
            readonly store: WorkerMcpStore;
            readonly ids: IdGenerator;
            readonly clock: Clock;
            /** For the clean-up of servers no worker reported for a week; none when not wired. */
            readonly workers?: LibraryWorkers;
            readonly agents?: AgentRepository;
        },
    ) {}

    async execute(input: {
        workspaceId: string;
        workerId: string;
        report: WorkerMcpReport;
    }): Promise<void> {
        await this.deps.store.recordReport({
            workspaceId: input.workspaceId,
            workerId: input.workerId,
            servers: input.report.servers,
            at: this.deps.clock.now(),
            newId: () => this.deps.ids.next(),
        });
        await this.forgetStale(input.workspaceId);
    }

    /**
     * Forgets servers no worker has reported for `WORKER_MCP_FORGET_AFTER_DAYS` days that are
     * off for agents and attached to no agent. Landed's record only: no config is touched.
     */
    private async forgetStale(workspaceId: string): Promise<void> {
        const { workers, agents, store, clock } = this.deps;
        if (workers === undefined || agents === undefined) return;
        const before = clock.now().getTime() - WORKER_MCP_FORGET_AFTER_DAYS * 24 * 60 * 60_000;
        const servers = await store.listByWorkspace(workspaceId);
        const workerIds = new Set((await workers.list(workspaceId)).map(({ id }) => id));
        const stale = servers.filter(
            (server) =>
                !reportedBy(server, workerIds) &&
                server.enabledAt === null &&
                server.lastSeenAt.getTime() < before,
        );
        if (stale.length === 0) return;
        const attached = await agents.listByWorkspace(workspaceId);
        await store.forget(
            stale
                .filter((server) => !attached.some((agent) => agent.usesMcpServer(server.id)))
                .map(({ id }) => id),
        );
    }
}

/**
 * Which worker has which server from workers, by name: a claim prefers a worker with them. A
 * worker whose last check of a server failed (or found it needs a browser sign-in) does not
 * count as having it, so a worker where it is connected is preferred.
 */
export class WorkerMcpPresence {
    constructor(private readonly deps: { readonly store: WorkerMcpStore }) {}

    async execute(input: { workspaceId: string }): Promise<Map<string, string[]>> {
        const byWorker = new Map<string, string[]>();
        for (const server of await this.deps.store.listByWorkspace(input.workspaceId)) {
            for (const { workerId, status } of server.hosts) {
                if (status === 'failed' || status === 'needsSignIn') continue;
                const names = byWorker.get(workerId) ?? [];
                if (!names.includes(server.name)) names.push(server.name);
                byWorker.set(workerId, names);
            }
        }
        return byWorker;
    }
}
