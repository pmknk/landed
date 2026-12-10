import { BlockSettings, DEFAULT_SUBPIPELINE_TOOL_SECONDS } from '@landed/contracts';
import { and, asc, eq } from 'drizzle-orm';
import { Block } from '../../domain/block/block.aggregate';
import { ConcurrencyError } from '../../domain/library.errors';
import type { BlockRepository } from '../../domain/ports/block.repository';
import type { LibraryDatabase } from './database';
import { blocks } from './schema';

type BlockRow = typeof blocks.$inferSelect;

/** A kind's own settings, as `config` keeps them. */
type BlockConfig = Record<string, unknown>;

/** The settings a kind keeps in `config`: an HTTP request, a script, or an object of them. */
function configOf(settings: BlockSettings): unknown {
    switch (settings.kind) {
        case 'http':
            return settings.request;
        case 'script':
            return settings.script;
        case 'mcp':
            return {
                server: settings.server,
                tool: settings.tool,
                timeoutSeconds: settings.timeoutSeconds,
            };
        case 'subpipeline':
            return { graph: settings.graph, toolTimeoutSeconds: settings.toolTimeoutSeconds };
    }
}

/** The kind's settings, from the row's `config`. */
function settingsOfConfig(kind: string, config: unknown): BlockConfig {
    switch (kind) {
        case 'http':
            return { request: config };
        case 'script':
            return { script: config };
        case 'subpipeline':
            return {
                toolTimeoutSeconds: DEFAULT_SUBPIPELINE_TOOL_SECONDS,
                ...(config as BlockConfig),
            };
        default:
            return { ...(config as BlockConfig) };
    }
}

/** The stored row as a block; the row is read through the contract's schema. */
function toDomain(row: BlockRow): Block {
    const config = settingsOfConfig(row.kind, row.config);
    return Block.restore({
        id: row.id,
        workspaceId: row.workspaceId,
        settings: BlockSettings.parse({
            kind: row.kind,
            name: row.name,
            description: row.description,
            inputs: row.inputs,
            outputs: row.outputs,
            usableAsTool: row.usableAsTool,
            ...config,
        }),
        version: row.version,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    });
}

/** The columns a block's save writes: everything but its id, workspace and birth. */
function settingsRow(block: Block) {
    const settings = block.settings;
    return {
        name: settings.name,
        description: settings.description,
        kind: settings.kind,
        inputs: settings.inputs,
        outputs: settings.outputs,
        config: configOf(settings),
        usableAsTool: settings.usableAsTool,
        version: block.version,
        updatedAt: block.updatedAt,
    };
}

/** Stores blocks in Postgres, one statement per call; a save checks the stored version. */
export class DrizzleBlockRepository implements BlockRepository {
    constructor(private readonly db: LibraryDatabase) {}

    async add(block: Block): Promise<void> {
        await this.db.insert(blocks).values({
            ...settingsRow(block),
            id: block.id,
            workspaceId: block.workspaceId,
            createdAt: block.createdAt,
        });
    }

    async save(block: Block, expectedVersion: number): Promise<void> {
        const saved = await this.db
            .update(blocks)
            .set(settingsRow(block))
            .where(and(eq(blocks.id, block.id), eq(blocks.version, expectedVersion)))
            .returning({ id: blocks.id });
        if (saved.length === 0) throw new ConcurrencyError();
    }

    async delete(block: Block): Promise<void> {
        await this.db.delete(blocks).where(eq(blocks.id, block.id));
    }

    async get(workspaceId: string, blockId: string): Promise<Block | null> {
        const [row] = await this.db
            .select()
            .from(blocks)
            .where(and(eq(blocks.workspaceId, workspaceId), eq(blocks.id, blockId)));
        return row === undefined ? null : toDomain(row);
    }

    async listByWorkspace(workspaceId: string): Promise<Block[]> {
        const rows = await this.db
            .select()
            .from(blocks)
            .where(eq(blocks.workspaceId, workspaceId))
            .orderBy(asc(blocks.name), asc(blocks.id));
        return rows.map(toDomain);
    }
}
