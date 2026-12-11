import { PipelineColor, PipelineGraph, PipelinePickRule } from '@landed/contracts';
import { and, asc, desc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { ConcurrencyError } from '../../domain/pipeline.errors';
import { Pipeline } from '../../domain/pipeline/pipeline.aggregate';
import type {
    PickRuleRepository,
    PipelineRepository,
    StoredPickRules,
} from '../../domain/ports/pipeline.repository';
import type { PipelineDatabase } from './database';
import { pipelinePickRules, pipelines } from './schema';

type PipelineRow = typeof pipelines.$inferSelect;

/** Postgres's `unique_violation`. */
const UNIQUE_VIOLATION = '23505';

const StoredRules = z.array(PipelinePickRule);

function toDomain(row: PipelineRow): Pipeline {
    return Pipeline.restore({
        id: row.id,
        projectId: row.projectId,
        workspaceId: row.workspaceId,
        name: row.name,
        description: row.description,
        color: PipelineColor.safeParse(row.color).data ?? 'blue',
        isDefault: row.isDefault,
        // Written only after the schema checked it; parsed again so a hand-edited row fails
        // loudly instead of reaching the web app.
        graph: row.graph === null ? null : PipelineGraph.parse(row.graph),
        version: row.version,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    });
}

/** Whether Postgres refused the write for a unique key. */
function isTaken(error: unknown): boolean {
    const cause = error instanceof Error && 'cause' in error ? error.cause : error;
    return (
        typeof cause === 'object' &&
        cause !== null &&
        'code' in cause &&
        cause.code === UNIQUE_VIOLATION
    );
}

/** Stores pipelines in Postgres; a save checks the stored version. */
export class DrizzlePipelineRepository implements PipelineRepository {
    constructor(private readonly db: PipelineDatabase) {}

    async add(pipeline: Pipeline): Promise<void> {
        try {
            await this.db.insert(pipelines).values({
                id: pipeline.id,
                projectId: pipeline.projectId,
                workspaceId: pipeline.workspaceId,
                name: pipeline.name,
                description: pipeline.description,
                color: pipeline.color,
                isDefault: pipeline.isDefault,
                graph: pipeline.graph,
                version: pipeline.version,
                createdAt: pipeline.createdAt,
                updatedAt: pipeline.updatedAt,
            });
        } catch (error) {
            // Someone else made the project's default (or this very pipeline) first.
            if (isTaken(error)) throw new ConcurrencyError();
            throw error;
        }
    }

    async save(pipeline: Pipeline, expectedVersion: number): Promise<void> {
        const saved = await this.db
            .update(pipelines)
            .set({
                name: pipeline.name,
                description: pipeline.description,
                color: pipeline.color,
                graph: pipeline.graph,
                version: pipeline.version,
                updatedAt: pipeline.updatedAt,
            })
            .where(
                and(
                    eq(pipelines.id, pipeline.id),
                    eq(pipelines.workspaceId, pipeline.workspaceId),
                    eq(pipelines.version, expectedVersion),
                ),
            )
            .returning({ id: pipelines.id });
        if (saved.length === 0) throw new ConcurrencyError();
    }

    async setDefault(pipeline: Pipeline): Promise<void> {
        await this.db.transaction(async (tx) => {
            // The old default goes first: the index allows one default per project.
            await tx
                .update(pipelines)
                .set({ isDefault: false })
                .where(
                    and(eq(pipelines.projectId, pipeline.projectId), ne(pipelines.id, pipeline.id)),
                );
            await tx
                .update(pipelines)
                .set({ isDefault: true })
                .where(eq(pipelines.id, pipeline.id));
        });
    }

    async delete(pipeline: Pipeline): Promise<void> {
        await this.db
            .delete(pipelines)
            .where(
                and(eq(pipelines.id, pipeline.id), eq(pipelines.workspaceId, pipeline.workspaceId)),
            );
    }

    async get(
        workspaceId: string,
        projectId: string,
        pipelineId: string,
    ): Promise<Pipeline | null> {
        const [row] = await this.db
            .select()
            .from(pipelines)
            .where(
                and(
                    eq(pipelines.workspaceId, workspaceId),
                    eq(pipelines.projectId, projectId),
                    eq(pipelines.id, pipelineId),
                ),
            );
        return row === undefined ? null : toDomain(row);
    }

    async listByProject(workspaceId: string, projectId: string): Promise<Pipeline[]> {
        const rows = await this.db
            .select()
            .from(pipelines)
            .where(and(eq(pipelines.workspaceId, workspaceId), eq(pipelines.projectId, projectId)))
            .orderBy(desc(pipelines.isDefault), asc(pipelines.name), asc(pipelines.createdAt));
        return rows.map(toDomain);
    }

    async listByWorkspace(workspaceId: string): Promise<Pipeline[]> {
        const rows = await this.db
            .select()
            .from(pipelines)
            .where(eq(pipelines.workspaceId, workspaceId));
        return rows.map(toDomain);
    }
}

/** Stores each project's pick rules in Postgres, as one row with a version. */
export class DrizzlePickRuleRepository implements PickRuleRepository {
    constructor(private readonly db: PipelineDatabase) {}

    async get(workspaceId: string, projectId: string): Promise<StoredPickRules> {
        const [row] = await this.db
            .select()
            .from(pipelinePickRules)
            .where(
                and(
                    eq(pipelinePickRules.workspaceId, workspaceId),
                    eq(pipelinePickRules.projectId, projectId),
                ),
            );
        if (row === undefined) return { rules: [], version: 0 };
        return { rules: StoredRules.safeParse(row.rules).data ?? [], version: row.version };
    }

    async save(
        workspaceId: string,
        projectId: string,
        rules: readonly PipelinePickRule[],
        expected: number,
        now: Date,
    ): Promise<void> {
        if (expected === 0) {
            try {
                await this.db.insert(pipelinePickRules).values({
                    projectId,
                    workspaceId,
                    rules: [...rules],
                    version: 1,
                    updatedAt: now,
                });
            } catch (error) {
                if (isTaken(error)) throw new ConcurrencyError();
                throw error;
            }
            return;
        }
        const saved = await this.db
            .update(pipelinePickRules)
            .set({ rules: [...rules], version: expected + 1, updatedAt: now })
            .where(
                and(
                    eq(pipelinePickRules.workspaceId, workspaceId),
                    eq(pipelinePickRules.projectId, projectId),
                    eq(pipelinePickRules.version, expected),
                ),
            )
            .returning({ projectId: pipelinePickRules.projectId });
        if (saved.length === 0) throw new ConcurrencyError();
    }
}
