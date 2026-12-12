import {
    AgentMemoriesMode,
    DEFAULT_TICKET_TYPES,
    ProjectRepositoryIds,
    TicketTypeList,
} from '@landed/contracts';
import { z } from 'zod';
import { and, asc, eq } from 'drizzle-orm';
import { ConcurrencyError, ProjectKeyTaken } from '../../domain/project.errors';
import type { ProjectRepository } from '../../domain/ports/project.repository';
import { Project } from '../../domain/project/project.aggregate';
import type { ProjectDatabase } from './database';
import { projects } from './schema';

type ProjectRow = typeof projects.$inferSelect;

/** The stored default repositories; a row that no longer parses reads as none. */
const StoredRepositoryIds = z.array(z.string());

/** Postgres's `unique_violation`. */
const UNIQUE_VIOLATION = '23505';

function toDomain(row: ProjectRow): Project {
    return Project.restore({
        id: row.id,
        workspaceId: row.workspaceId,
        settings: {
            name: row.name,
            key: row.key,
            // Written only from checked values; one that no longer parses reads as none.
            repositoryIds:
                ProjectRepositoryIds.safeParse(row.repositoryIds).data ??
                StoredRepositoryIds.safeParse(row.repositoryIds).data ??
                [],
            description: row.description,
            // Written only from checked values; a row that no longer parses gets the defaults.
            ticketTypes: TicketTypeList.safeParse(row.ticketTypes).data ?? [
                ...DEFAULT_TICKET_TYPES,
            ],
            maxSpendPerTicketUsd:
                row.maxSpendPerTicketCents === null ? null : row.maxSpendPerTicketCents / 100,
            agentMemories:
                AgentMemoriesMode.safeParse(row.agentMemories).data ??
                AgentMemoriesMode.enum.needApproval,
        },
        version: row.version,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    });
}

/** The columns a project's save writes: everything but its id, workspace and birth. */
function settingsRow(project: Project) {
    const { maxSpendPerTicketUsd, ...settings } = project.settings;
    return {
        ...settings,
        maxSpendPerTicketCents:
            maxSpendPerTicketUsd === null ? null : Math.round(maxSpendPerTicketUsd * 100),
        version: project.version,
        updatedAt: project.updatedAt,
    };
}

/** Whether Postgres refused the write for the workspace's unique keys. */
function isKeyTaken(error: unknown): boolean {
    const cause = error instanceof Error && 'cause' in error ? error.cause : error;
    return (
        typeof cause === 'object' &&
        cause !== null &&
        'code' in cause &&
        cause.code === UNIQUE_VIOLATION
    );
}

/** Stores projects in Postgres, one statement per call; a save checks the stored version. */
export class DrizzleProjectRepository implements ProjectRepository {
    constructor(private readonly db: ProjectDatabase) {}

    async add(project: Project): Promise<void> {
        try {
            await this.db.insert(projects).values({
                ...settingsRow(project),
                id: project.id,
                workspaceId: project.workspaceId,
                createdAt: project.createdAt,
            });
        } catch (error) {
            if (isKeyTaken(error)) throw new ProjectKeyTaken();
            throw error;
        }
    }

    async save(project: Project, expectedVersion: number): Promise<void> {
        let saved: { id: string }[];
        try {
            saved = await this.db
                .update(projects)
                .set(settingsRow(project))
                .where(and(eq(projects.id, project.id), eq(projects.version, expectedVersion)))
                .returning({ id: projects.id });
        } catch (error) {
            if (isKeyTaken(error)) throw new ProjectKeyTaken();
            throw error;
        }
        if (saved.length === 0) throw new ConcurrencyError();
    }

    async delete(project: Project): Promise<void> {
        await this.db.delete(projects).where(eq(projects.id, project.id));
    }

    async get(workspaceId: string, projectId: string): Promise<Project | null> {
        const [row] = await this.db
            .select()
            .from(projects)
            .where(and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId)));
        return row === undefined ? null : toDomain(row);
    }

    async listByWorkspace(workspaceId: string): Promise<Project[]> {
        const rows = await this.db
            .select()
            .from(projects)
            .where(eq(projects.workspaceId, workspaceId))
            .orderBy(asc(projects.name), asc(projects.id));
        return rows.map(toDomain);
    }
}
