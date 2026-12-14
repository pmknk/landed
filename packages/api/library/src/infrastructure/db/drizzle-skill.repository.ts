import { SkillFile, SkillInvocation } from '@landed/contracts';
import { z } from 'zod';
import { and, asc, eq } from 'drizzle-orm';
import { ConcurrencyError, SkillFolderTaken } from '../../domain/library.errors';
import type { SkillRepository } from '../../domain/ports/skill.repository';
import { Skill } from '../../domain/skill/skill.aggregate';
import type { LibraryDatabase } from './database';
import { skills } from './schema';

type SkillRow = typeof skills.$inferSelect;

/** Postgres's `unique_violation`. */
const UNIQUE_VIOLATION = '23505';

function toDomain(row: SkillRow): Skill {
    return Skill.restore({
        id: row.id,
        workspaceId: row.workspaceId,
        settings: {
            name: row.name,
            folderName: row.folderName,
            description: row.description,
            invocation: SkillInvocation.parse(row.invocation),
            body: row.body,
            extraFrontmatter: row.extraFrontmatter,
            // Files saved before folders, modes and binaries read with their defaults.
            files: z.array(SkillFile).parse(row.files),
        },
        version: row.version,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    });
}

/** The columns a skill's save writes: everything but its id, workspace and birth. */
function settingsRow(skill: Skill) {
    const settings = skill.settings;
    return {
        name: settings.name,
        folderName: settings.folderName,
        description: settings.description,
        invocation: settings.invocation,
        body: settings.body,
        extraFrontmatter: settings.extraFrontmatter,
        files: settings.files,
        version: skill.version,
        updatedAt: skill.updatedAt,
    };
}

/** Whether Postgres refused the write for the workspace's unique folder names. */
function isFolderTaken(error: unknown): boolean {
    const cause = error instanceof Error && 'cause' in error ? error.cause : error;
    return (
        typeof cause === 'object' &&
        cause !== null &&
        'code' in cause &&
        cause.code === UNIQUE_VIOLATION
    );
}

/** Stores skills in Postgres, one statement per call; a save checks the stored version. */
export class DrizzleSkillRepository implements SkillRepository {
    constructor(private readonly db: LibraryDatabase) {}

    async add(skill: Skill): Promise<void> {
        try {
            await this.db.insert(skills).values({
                ...settingsRow(skill),
                id: skill.id,
                workspaceId: skill.workspaceId,
                createdAt: skill.createdAt,
            });
        } catch (error) {
            if (isFolderTaken(error)) throw new SkillFolderTaken();
            throw error;
        }
    }

    async save(skill: Skill, expectedVersion: number): Promise<void> {
        let saved: { id: string }[];
        try {
            saved = await this.db
                .update(skills)
                .set(settingsRow(skill))
                .where(and(eq(skills.id, skill.id), eq(skills.version, expectedVersion)))
                .returning({ id: skills.id });
        } catch (error) {
            if (isFolderTaken(error)) throw new SkillFolderTaken();
            throw error;
        }
        if (saved.length === 0) throw new ConcurrencyError();
    }

    async delete(skill: Skill): Promise<void> {
        await this.db.delete(skills).where(eq(skills.id, skill.id));
    }

    async get(workspaceId: string, skillId: string): Promise<Skill | null> {
        const [row] = await this.db
            .select()
            .from(skills)
            .where(and(eq(skills.workspaceId, workspaceId), eq(skills.id, skillId)));
        return row === undefined ? null : toDomain(row);
    }

    async listByWorkspace(workspaceId: string): Promise<Skill[]> {
        const rows = await this.db
            .select()
            .from(skills)
            .where(eq(skills.workspaceId, workspaceId))
            .orderBy(asc(skills.name), asc(skills.id));
        return rows.map(toDomain);
    }
}
