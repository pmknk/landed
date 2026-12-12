import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import {
    MemoryScopeKind,
    MemoryStatus,
    MemoryUseHow,
    type MemoryScope,
    type MemoryUsage,
    type MemoryUse,
} from '@landed/contracts';
import { ConcurrencyError, MemoryNameTaken } from '../../domain/library.errors';
import { Memory } from '../../domain/memory/memory.aggregate';
import type {
    MemoryRepository,
    MemoryUseStore,
    NewMemoryUse,
} from '../../domain/ports/memory.repository';
import type { LibraryDatabase } from './database';
import { memories, memoryPins, memoryUses } from './schema';

type MemoryRow = typeof memories.$inferSelect;
type MemoryUseRow = typeof memoryUses.$inferSelect;

/** Postgres's `unique_violation`. */
const UNIQUE_VIOLATION = '23505';

function isNameTaken(error: unknown): boolean {
    const cause = error instanceof Error && 'cause' in error ? error.cause : error;
    return (
        typeof cause === 'object' &&
        cause !== null &&
        'code' in cause &&
        cause.code === UNIQUE_VIOLATION
    );
}

function scopeOf(row: MemoryRow): MemoryScope {
    if (row.scopeKind === MemoryScopeKind.enum.project && row.scopeProjectId !== null) {
        return { kind: 'project', projectId: row.scopeProjectId };
    }
    if (row.scopeKind === MemoryScopeKind.enum.repository && row.scopeRepositoryKey !== null) {
        return { kind: 'repository', repositoryKey: row.scopeRepositoryKey };
    }
    return { kind: 'workspace' };
}

function toDomain(row: MemoryRow): Memory {
    return Memory.restore({
        id: row.id,
        workspaceId: row.workspaceId,
        settings: {
            name: row.name,
            description: row.description,
            body: row.body,
            scope: scopeOf(row),
        },
        status: MemoryStatus.safeParse(row.status).data ?? MemoryStatus.enum.draft,
        source: {
            personId: row.sourcePersonId,
            personName: row.sourcePersonName,
            agentName: row.sourceAgentName,
            nodeTitle: row.sourceNodeTitle,
            ticketId: row.sourceTicketId,
            ticketKey: row.sourceTicketKey,
            projectId: row.sourceProjectId,
            run: row.sourceRun,
        },
        approvedBy:
            row.approvedById === null ? null : { id: row.approvedById, name: row.approvedByName },
        approvedAt: row.approvedAt,
        updatedBy:
            row.updatedById === null ? null : { id: row.updatedById, name: row.updatedByName },
        version: row.version,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    });
}

/** The columns a save writes. */
function settingsRow(memory: Memory) {
    const { name, description, body, scope } = memory.settings;
    return {
        name,
        description,
        body,
        scopeKind: scope.kind,
        scopeProjectId: scope.kind === 'project' ? scope.projectId : null,
        scopeRepositoryKey: scope.kind === 'repository' ? scope.repositoryKey : null,
        scopeKey: memory.scopeKey,
        status: memory.status,
        approvedById: memory.approvedBy?.id ?? null,
        approvedByName: memory.approvedBy?.name ?? null,
        approvedAt: memory.approvedAt,
        updatedById: memory.updatedBy?.id ?? null,
        updatedByName: memory.updatedBy?.name ?? null,
        version: memory.version,
        updatedAt: memory.updatedAt,
    };
}

/** `%word%` for ILIKE, with its wildcards taken literally. */
const likeOf = (word: string): string => `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Stores memories in Postgres, one statement per call; a save checks the stored version. */
export class DrizzleMemoryRepository implements MemoryRepository {
    constructor(private readonly db: LibraryDatabase) {}

    async add(memory: Memory): Promise<void> {
        const source = memory.source;
        try {
            await this.db.insert(memories).values({
                ...settingsRow(memory),
                id: memory.id,
                workspaceId: memory.workspaceId,
                sourcePersonId: source.personId,
                sourcePersonName: source.personName,
                sourceAgentName: source.agentName,
                sourceNodeTitle: source.nodeTitle,
                sourceTicketId: source.ticketId,
                sourceTicketKey: source.ticketKey,
                sourceProjectId: source.projectId,
                sourceRun: source.run,
                createdAt: memory.createdAt,
            });
        } catch (error) {
            if (isNameTaken(error)) throw new MemoryNameTaken();
            throw error;
        }
    }

    async save(memory: Memory, expectedVersion: number): Promise<void> {
        let saved: { id: string }[];
        try {
            saved = await this.db
                .update(memories)
                .set(settingsRow(memory))
                .where(and(eq(memories.id, memory.id), eq(memories.version, expectedVersion)))
                .returning({ id: memories.id });
        } catch (error) {
            if (isNameTaken(error)) throw new MemoryNameTaken();
            throw error;
        }
        if (saved.length === 0) throw new ConcurrencyError();
    }

    async delete(memory: Memory): Promise<void> {
        await this.db.delete(memories).where(eq(memories.id, memory.id));
    }

    async get(workspaceId: string, memoryId: string): Promise<Memory | null> {
        const [row] = await this.db
            .select()
            .from(memories)
            .where(and(eq(memories.workspaceId, workspaceId), eq(memories.id, memoryId)));
        return row === undefined ? null : toDomain(row);
    }

    async listByWorkspace(workspaceId: string): Promise<Memory[]> {
        const rows = await this.db
            .select()
            .from(memories)
            .where(eq(memories.workspaceId, workspaceId))
            .orderBy(asc(memories.name), asc(memories.id));
        return rows.map(toDomain);
    }

    async listInScopes(
        workspaceId: string,
        scopeKeys: readonly string[],
        statuses: readonly MemoryStatus[],
    ): Promise<Memory[]> {
        if (scopeKeys.length === 0 || statuses.length === 0) return [];
        const rows = await this.db
            .select()
            .from(memories)
            .where(
                and(
                    eq(memories.workspaceId, workspaceId),
                    inArray(memories.scopeKey, [...scopeKeys]),
                    inArray(memories.status, [...statuses]),
                ),
            )
            .orderBy(asc(memories.name), asc(memories.id));
        return rows.map(toDomain);
    }

    async search(
        workspaceId: string,
        scopeKeys: readonly string[],
        query: string,
        limit: number,
    ): Promise<Memory[]> {
        const words = query
            .toLowerCase()
            .split(/\s+/)
            .filter((word) => word !== '')
            .slice(0, 10);
        if (scopeKeys.length === 0 || words.length === 0) return [];
        const matches: SQL[] = words.map(
            (word) =>
                or(
                    ilike(memories.name, likeOf(word)),
                    ilike(memories.description, likeOf(word)),
                    ilike(memories.body, likeOf(word)),
                ) ?? sql`false`,
        );
        const rank = sql<number>`(${sql.join(
            words.map(
                (word) =>
                    sql`(case when ${memories.name} ilike ${likeOf(word)} then 4 when ${memories.description} ilike ${likeOf(word)} then 2 else 1 end)`,
            ),
            sql` + `,
        )})`;
        const rows = await this.db
            .select()
            .from(memories)
            .where(
                and(
                    eq(memories.workspaceId, workspaceId),
                    inArray(memories.scopeKey, [...scopeKeys]),
                    eq(memories.status, MemoryStatus.enum.approved),
                    ...matches,
                ),
            )
            .orderBy(desc(rank), asc(memories.name))
            .limit(limit);
        return rows.map(toDomain);
    }
}

function useOf(row: MemoryUseRow & { memoryName: string }): MemoryUse {
    return {
        memoryId: row.memoryId,
        memoryName: row.memoryName,
        how: MemoryUseHow.safeParse(row.how).data ?? MemoryUseHow.enum.opened,
        ticketId: row.ticketId,
        ticketKey: row.ticketKey,
        projectId: row.projectId,
        agentName: row.agentName,
        nodeTitle: row.nodeTitle,
        run: row.run,
        at: row.at.toISOString(),
    };
}

/** Records memory uses and ticket pins in Postgres. */
export class DrizzleMemoryUseStore implements MemoryUseStore {
    constructor(private readonly db: LibraryDatabase) {}

    async record(use: NewMemoryUse): Promise<void> {
        await this.db.insert(memoryUses).values(use).onConflictDoNothing();
    }

    async usageByMemory(workspaceId: string): Promise<Map<string, MemoryUsage>> {
        const counts = await this.db
            .select({
                memoryId: memoryUses.memoryId,
                tickets: sql<number>`count(distinct coalesce(${memoryUses.ticketId}::text, ${memoryUses.jobId}::text))::int`,
            })
            .from(memoryUses)
            .where(eq(memoryUses.workspaceId, workspaceId))
            .groupBy(memoryUses.memoryId);
        const last = await this.db
            .selectDistinctOn([memoryUses.memoryId], {
                memoryId: memoryUses.memoryId,
                ticketId: memoryUses.ticketId,
                ticketKey: memoryUses.ticketKey,
                projectId: memoryUses.projectId,
                at: memoryUses.at,
            })
            .from(memoryUses)
            .where(eq(memoryUses.workspaceId, workspaceId))
            .orderBy(memoryUses.memoryId, desc(memoryUses.at));
        const lastById = new Map(last.map((row) => [row.memoryId, row]));
        return new Map(
            counts.map(({ memoryId, tickets }) => {
                const latest = lastById.get(memoryId);
                return [
                    memoryId,
                    {
                        tickets: Number(tickets),
                        lastTicketId: latest?.ticketId ?? null,
                        lastTicketKey: latest?.ticketKey ?? null,
                        lastProjectId: latest?.projectId ?? null,
                        lastUsedAt: latest?.at.toISOString() ?? null,
                    },
                ];
            }),
        );
    }

    async usesOfMemory(workspaceId: string, memoryId: string, limit: number): Promise<MemoryUse[]> {
        const rows = await this.db
            .select({ use: memoryUses, memoryName: memories.name })
            .from(memoryUses)
            .innerJoin(memories, eq(memories.id, memoryUses.memoryId))
            .where(and(eq(memoryUses.workspaceId, workspaceId), eq(memoryUses.memoryId, memoryId)))
            .orderBy(desc(memoryUses.at))
            .limit(limit);
        return rows.map(({ use, memoryName }) => useOf({ ...use, memoryName }));
    }

    async usesOfTicket(workspaceId: string, ticketId: string): Promise<MemoryUse[]> {
        const rows = await this.db
            .select({ use: memoryUses, memoryName: memories.name })
            .from(memoryUses)
            .innerJoin(memories, eq(memories.id, memoryUses.memoryId))
            .where(and(eq(memoryUses.workspaceId, workspaceId), eq(memoryUses.ticketId, ticketId)))
            .orderBy(asc(memoryUses.at));
        return rows.map(({ use, memoryName }) => useOf({ ...use, memoryName }));
    }

    async pinsOf(workspaceId: string, ticketId: string): Promise<string[]> {
        const rows = await this.db
            .select({ memoryId: memoryPins.memoryId })
            .from(memoryPins)
            .where(and(eq(memoryPins.workspaceId, workspaceId), eq(memoryPins.ticketId, ticketId)))
            .orderBy(asc(memoryPins.position));
        return rows.map(({ memoryId }) => memoryId);
    }

    async setPins(
        workspaceId: string,
        ticketId: string,
        memoryIds: readonly string[],
        at: Date,
    ): Promise<void> {
        await this.db.transaction(async (tx) => {
            await tx
                .delete(memoryPins)
                .where(
                    and(eq(memoryPins.workspaceId, workspaceId), eq(memoryPins.ticketId, ticketId)),
                );
            if (memoryIds.length === 0) return;
            await tx.insert(memoryPins).values(
                memoryIds.map((memoryId, position) => ({
                    workspaceId,
                    ticketId,
                    memoryId,
                    position,
                    pinnedAt: at,
                })),
            );
        });
    }
}
