import {
    McpServerTool,
    WorkerMcpScope,
    WorkerMcpSignIn,
    WorkerMcpStatus,
    WorkerMcpStatusSource,
    WorkerMcpTransport,
    type WorkerMcpReportedServer,
} from '@landed/contracts';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type {
    StoredWorkerMcpHost,
    StoredWorkerMcpServer,
    WorkerMcpStore,
} from '../../domain/ports/worker-mcp.store';
import type { LibraryDatabase } from './database';
import { workerMcpScans, workerMcpServerHosts, workerMcpServers } from './schema';

type ServerRow = typeof workerMcpServers.$inferSelect;
type HostRow = typeof workerMcpServerHosts.$inferSelect;

function hostOf(row: HostRow): StoredWorkerMcpHost {
    return {
        workerId: row.workerId,
        scope: WorkerMcpScope.parse(row.scope),
        transport: WorkerMcpTransport.catch('other').parse(row.transport),
        seenAt: row.seenAt,
        listedAt: row.listedAt,
        status: WorkerMcpStatus.catch('unchecked').parse(row.status),
        statusReason: row.statusReason,
        signIn: row.signIn === null ? null : WorkerMcpSignIn.catch('unknown').parse(row.signIn),
        statusSource:
            row.statusSource === null
                ? null
                : WorkerMcpStatusSource.catch('landed').parse(row.statusSource),
        toolCount: row.toolCount,
        tools: row.tools === null ? null : z.array(McpServerTool).parse(row.tools),
        runTools: row.runTools === null ? null : z.array(z.string()).catch([]).parse(row.runTools),
        runToolsAt: row.runToolsAt,
        suggestedTemplate: row.suggestedTemplate,
    };
}

function toStored(row: ServerRow, hosts: readonly HostRow[]): StoredWorkerMcpServer {
    return {
        id: row.id,
        workspaceId: row.workspaceId,
        name: row.name,
        enabledAt: row.enabledAt,
        enabledBy: row.enabledBy,
        tools: row.tools === null ? null : z.array(McpServerTool).parse(row.tools),
        toolsCheckedAt: row.toolsCheckedAt,
        toolsError: row.toolsError,
        toolsErrorAt: row.toolsErrorAt,
        listRequestedAt: row.listRequestedAt,
        lastSeenAt: row.lastSeenAt,
        createdAt: row.createdAt,
        hosts: hosts.filter(({ serverId }) => serverId === row.id).map(hostOf),
    };
}

/** Stores servers from workers in Postgres; a worker's report is written in one transaction. */
export class DrizzleWorkerMcpStore implements WorkerMcpStore {
    constructor(
        private readonly db: LibraryDatabase,
        /** Told after a person asked workers for something (a list, a rescan): wakes them. */
        private readonly onRequested?: () => void,
    ) {}

    async listByWorkspace(workspaceId: string): Promise<StoredWorkerMcpServer[]> {
        const rows = await this.db
            .select()
            .from(workerMcpServers)
            .where(eq(workerMcpServers.workspaceId, workspaceId))
            .orderBy(asc(workerMcpServers.name));
        const hosts = await this.db
            .select()
            .from(workerMcpServerHosts)
            .where(eq(workerMcpServerHosts.workspaceId, workspaceId));
        return rows.map((row) => toStored(row, hosts));
    }

    async get(workspaceId: string, serverId: string): Promise<StoredWorkerMcpServer | null> {
        const [row] = await this.db
            .select()
            .from(workerMcpServers)
            .where(
                and(
                    eq(workerMcpServers.workspaceId, workspaceId),
                    eq(workerMcpServers.id, serverId),
                ),
            );
        if (row === undefined) return null;
        const hosts = await this.db
            .select()
            .from(workerMcpServerHosts)
            .where(eq(workerMcpServerHosts.serverId, row.id));
        return toStored(row, hosts);
    }

    async recordReport(input: {
        workspaceId: string;
        workerId: string;
        servers: readonly WorkerMcpReportedServer[];
        at: Date;
        newId: () => string;
    }): Promise<void> {
        const { workspaceId, workerId, at } = input;
        await this.db.transaction(async (tx) => {
            const names = [...new Set(input.servers.map(({ name }) => name))];
            const existing =
                names.length === 0
                    ? []
                    : await tx
                          .select()
                          .from(workerMcpServers)
                          .where(
                              and(
                                  eq(workerMcpServers.workspaceId, workspaceId),
                                  inArray(workerMcpServers.name, names),
                              ),
                          );
            const idOf = new Map(existing.map((row) => [row.name, row.id]));
            for (const name of names) {
                if (idOf.has(name)) continue;
                const id = input.newId();
                await tx
                    .insert(workerMcpServers)
                    .values({ id, workspaceId, name, lastSeenAt: at, createdAt: at })
                    .onConflictDoNothing();
                const [row] = await tx
                    .select({ id: workerMcpServers.id })
                    .from(workerMcpServers)
                    .where(
                        and(
                            eq(workerMcpServers.workspaceId, workspaceId),
                            eq(workerMcpServers.name, name),
                        ),
                    );
                if (row !== undefined) idOf.set(name, row.id);
            }
            // A host's last check survives a report that did not check it again.
            const before = await tx
                .select()
                .from(workerMcpServerHosts)
                .where(eq(workerMcpServerHosts.workerId, workerId));
            const checkedBefore = new Map(
                before.map((row) => [`${row.serverId}|${row.scope}`, row]),
            );
            await tx
                .delete(workerMcpServerHosts)
                .where(eq(workerMcpServerHosts.workerId, workerId));
            for (const server of input.servers) {
                const serverId = idOf.get(server.name);
                if (serverId === undefined) continue;
                const listed =
                    server.status !== null || server.tools !== null || server.toolsError !== null;
                const had = checkedBefore.get(`${serverId}|${server.scope}`);
                // Tools a run saw survive a report without new ones.
                const seen =
                    server.runTools !== null
                        ? {
                              runTools: [...server.runTools],
                              runToolsAt:
                                  server.runToolsAt === null ? at : new Date(server.runToolsAt),
                          }
                        : { runTools: had?.runTools ?? null, runToolsAt: had?.runToolsAt ?? null };
                const check = listed
                    ? {
                          listedAt: at,
                          status: server.status ?? (server.tools !== null ? 'connected' : 'failed'),
                          statusReason: server.statusReason ?? server.toolsError,
                          signIn: server.signIn,
                          statusSource: server.statusSource,
                          toolCount: server.tools?.length ?? null,
                          tools: server.tools === null ? null : [...server.tools],
                          suggestedTemplate: server.suggestedTemplate,
                      }
                    : {
                          listedAt: had?.listedAt ?? null,
                          status: had?.status ?? 'unchecked',
                          statusReason: had?.statusReason ?? null,
                          signIn: had?.signIn ?? null,
                          statusSource: had?.statusSource ?? null,
                          toolCount: had?.toolCount ?? null,
                          tools: had?.tools ?? null,
                          suggestedTemplate:
                              server.suggestedTemplate ?? had?.suggestedTemplate ?? null,
                      };
                await tx
                    .insert(workerMcpServerHosts)
                    .values({
                        serverId,
                        workspaceId,
                        workerId,
                        scope: server.scope,
                        transport: server.transport,
                        seenAt: at,
                        ...check,
                        ...seen,
                    })
                    .onConflictDoNothing();
                await tx
                    .update(workerMcpServers)
                    .set({
                        lastSeenAt: at,
                        ...(server.tools !== null
                            ? {
                                  tools: [...server.tools],
                                  toolsCheckedAt: at,
                                  toolsError: null,
                                  toolsErrorAt: null,
                              }
                            : server.toolsError !== null
                              ? { toolsError: server.toolsError, toolsErrorAt: at }
                              : {}),
                    })
                    .where(eq(workerMcpServers.id, serverId));
            }
            await tx
                .insert(workerMcpScans)
                .values({ workerId, workspaceId, reportedAt: at })
                .onConflictDoUpdate({
                    target: workerMcpScans.workerId,
                    set: { reportedAt: at, workspaceId },
                });
        });
    }

    async setEnabled(serverId: string, enabled: { by: string; at: Date } | null): Promise<void> {
        await this.db
            .update(workerMcpServers)
            .set({ enabledAt: enabled?.at ?? null, enabledBy: enabled?.by ?? null })
            .where(eq(workerMcpServers.id, serverId));
    }

    async requestList(serverId: string, at: Date): Promise<void> {
        await this.db
            .update(workerMcpServers)
            .set({ listRequestedAt: at })
            .where(eq(workerMcpServers.id, serverId));
        this.onRequested?.();
    }

    async requestListAll(workspaceId: string, at: Date): Promise<void> {
        await this.db
            .update(workerMcpServers)
            .set({ listRequestedAt: at })
            .where(eq(workerMcpServers.workspaceId, workspaceId));
        this.onRequested?.();
    }

    async requestRescan(
        workspaceId: string,
        workerIds: readonly string[],
        at: Date,
    ): Promise<void> {
        for (const workerId of workerIds) {
            await this.db
                .insert(workerMcpScans)
                .values({ workerId, workspaceId, rescanRequestedAt: at })
                .onConflictDoUpdate({
                    target: workerMcpScans.workerId,
                    set: { rescanRequestedAt: at },
                });
        }
        this.onRequested?.();
    }

    async forget(serverIds: readonly string[]): Promise<void> {
        if (serverIds.length === 0) return;
        await this.db.transaction(async (tx) => {
            await tx
                .delete(workerMcpServerHosts)
                .where(inArray(workerMcpServerHosts.serverId, [...serverIds]));
            await tx.delete(workerMcpServers).where(inArray(workerMcpServers.id, [...serverIds]));
        });
    }

    async rescanWanted(workerId: string): Promise<boolean> {
        const [row] = await this.db
            .select({
                wanted: sql<boolean>`${workerMcpScans.rescanRequestedAt} is not null and (${workerMcpScans.reportedAt} is null or ${workerMcpScans.rescanRequestedAt} > ${workerMcpScans.reportedAt})`,
            })
            .from(workerMcpScans)
            .where(eq(workerMcpScans.workerId, workerId));
        return row?.wanted === true;
    }
}
