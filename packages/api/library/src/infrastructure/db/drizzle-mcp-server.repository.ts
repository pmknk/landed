import { HttpHeader, McpEnvVar, McpServerTool, McpTransport } from '@landed/contracts';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { McpServer } from '../../domain/mcp-server/mcp-server.aggregate';
import { ConcurrencyError, McpServerNameTaken } from '../../domain/library.errors';
import type { McpServerRepository } from '../../domain/ports/mcp-server.repository';
import type { LibraryDatabase } from './database';
import { mcpServers } from './schema';

type McpServerRow = typeof mcpServers.$inferSelect;

/** Postgres's `unique_violation`. */
const UNIQUE_VIOLATION = '23505';

function toDomain(row: McpServerRow): McpServer {
    return McpServer.restore({
        id: row.id,
        workspaceId: row.workspaceId,
        settings: {
            name: row.name,
            description: row.description,
            transport: McpTransport.parse(row.transport),
            command: row.command,
            args: row.args,
            url: row.url,
            env: z.array(McpEnvVar).parse(row.env),
            headers: z.array(HttpHeader).parse(row.headers),
            readOnlyTools: row.readOnlyTools,
            templateId: row.templateId,
        },
        version: row.version,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        check: {
            tools: row.tools === null ? null : z.array(McpServerTool).parse(row.tools),
            toolsCheckedAt: row.toolsCheckedAt,
            toolsError: row.toolsError,
            toolsErrorAt: row.toolsErrorAt,
        },
    });
}

/** Whether Postgres refused the write for the workspace's unique names. */
function isNameTaken(error: unknown): boolean {
    const cause = error instanceof Error && 'cause' in error ? error.cause : error;
    return (
        typeof cause === 'object' &&
        cause !== null &&
        'code' in cause &&
        cause.code === UNIQUE_VIOLATION
    );
}

function checkRow(server: McpServer) {
    const check = server.check;
    return {
        tools: check.tools === null ? null : [...check.tools],
        toolsCheckedAt: check.toolsCheckedAt,
        toolsError: check.toolsError,
        toolsErrorAt: check.toolsErrorAt,
    };
}

/** Stores MCP servers in Postgres, one statement per call; a save checks the stored version. */
export class DrizzleMcpServerRepository implements McpServerRepository {
    constructor(private readonly db: LibraryDatabase) {}

    async add(server: McpServer): Promise<void> {
        try {
            await this.db.insert(mcpServers).values({
                ...server.settings,
                ...checkRow(server),
                id: server.id,
                workspaceId: server.workspaceId,
                version: server.version,
                createdAt: server.createdAt,
                updatedAt: server.updatedAt,
            });
        } catch (error) {
            if (isNameTaken(error)) throw new McpServerNameTaken();
            throw error;
        }
    }

    async save(server: McpServer, expectedVersion: number): Promise<void> {
        let saved: { id: string }[];
        try {
            saved = await this.db
                .update(mcpServers)
                .set({
                    ...server.settings,
                    version: server.version,
                    updatedAt: server.updatedAt,
                })
                .where(and(eq(mcpServers.id, server.id), eq(mcpServers.version, expectedVersion)))
                .returning({ id: mcpServers.id });
        } catch (error) {
            if (isNameTaken(error)) throw new McpServerNameTaken();
            throw error;
        }
        if (saved.length === 0) throw new ConcurrencyError();
    }

    async saveCheck(server: McpServer): Promise<void> {
        await this.db.update(mcpServers).set(checkRow(server)).where(eq(mcpServers.id, server.id));
    }

    async delete(server: McpServer): Promise<void> {
        await this.db.delete(mcpServers).where(eq(mcpServers.id, server.id));
    }

    async get(workspaceId: string, serverId: string): Promise<McpServer | null> {
        const [row] = await this.db
            .select()
            .from(mcpServers)
            .where(and(eq(mcpServers.workspaceId, workspaceId), eq(mcpServers.id, serverId)));
        return row === undefined ? null : toDomain(row);
    }

    async listByWorkspace(workspaceId: string): Promise<McpServer[]> {
        const rows = await this.db
            .select()
            .from(mcpServers)
            .where(eq(mcpServers.workspaceId, workspaceId))
            .orderBy(asc(mcpServers.name), asc(mcpServers.id));
        return rows.map(toDomain);
    }
}
