import { PipelineGraph } from '@landed/contracts';
import { and, eq } from 'drizzle-orm';
import { ConcurrencyError } from '../../domain/pipeline.errors';
import { Pipeline } from '../../domain/pipeline/pipeline.aggregate';
import type { PipelineRepository } from '../../domain/ports/pipeline.repository';
import type { PipelineDatabase } from './database';
import { pipelines } from './schema';

type PipelineRow = typeof pipelines.$inferSelect;

/** Postgres's `unique_violation`. */
const UNIQUE_VIOLATION = '23505';

function toDomain(row: PipelineRow): Pipeline {
    return Pipeline.restore({
        projectId: row.projectId,
        workspaceId: row.workspaceId,
        // Written only after the schema checked it; parsed again so a hand-edited row fails
        // loudly instead of reaching the web app.
        graph: PipelineGraph.parse(row.graph),
        version: row.version,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    });
}

/** Whether Postgres refused the insert for the project's primary key. */
function isTaken(error: unknown): boolean {
    const cause = error instanceof Error && 'cause' in error ? error.cause : error;
    return (
        typeof cause === 'object' &&
        cause !== null &&
        'code' in cause &&
        cause.code === UNIQUE_VIOLATION
    );
}

/** Stores pipelines in Postgres, one statement per call; a save checks the stored version. */
export class DrizzlePipelineRepository implements PipelineRepository {
    constructor(private readonly db: PipelineDatabase) {}

    async save(pipeline: Pipeline, expectedVersion: number): Promise<void> {
        const values = {
            graph: pipeline.graph,
            version: pipeline.version,
            updatedAt: pipeline.updatedAt,
        };
        if (expectedVersion === 0) {
            try {
                await this.db.insert(pipelines).values({
                    ...values,
                    projectId: pipeline.projectId,
                    workspaceId: pipeline.workspaceId,
                    createdAt: pipeline.createdAt,
                });
            } catch (error) {
                // Someone else saved the project's first pipeline first.
                if (isTaken(error)) throw new ConcurrencyError();
                throw error;
            }
            return;
        }
        const saved = await this.db
            .update(pipelines)
            .set(values)
            .where(
                and(
                    eq(pipelines.projectId, pipeline.projectId),
                    eq(pipelines.workspaceId, pipeline.workspaceId),
                    eq(pipelines.version, expectedVersion),
                ),
            )
            .returning({ projectId: pipelines.projectId });
        if (saved.length === 0) throw new ConcurrencyError();
    }

    async get(workspaceId: string, projectId: string): Promise<Pipeline | null> {
        const [row] = await this.db
            .select()
            .from(pipelines)
            .where(and(eq(pipelines.workspaceId, workspaceId), eq(pipelines.projectId, projectId)));
        return row === undefined ? null : toDomain(row);
    }

    async listByWorkspace(workspaceId: string): Promise<Pipeline[]> {
        const rows = await this.db
            .select()
            .from(pipelines)
            .where(eq(pipelines.workspaceId, workspaceId));
        return rows.map(toDomain);
    }
}
