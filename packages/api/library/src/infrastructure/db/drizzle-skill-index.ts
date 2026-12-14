import {
    SkillIndexFile,
    SkillInvocation,
    SkippedFile,
    TestEnvironment,
    type GlobalSkill,
    type RepoSkill,
    type SkillIndex,
} from '@landed/contracts';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { SkillIndexRepository } from '../../domain/ports/skill-index';
import type { LibraryDatabase } from './database';
import { globalSkills, repoSkills } from './schema';

const Files = z.array(SkillIndexFile);
const Skipped = z.array(SkippedFile);

/** A stored environment, or null when there is none or it no longer reads. */
const environmentOf = (value: unknown): TestEnvironment | null => {
    const parsed = TestEnvironment.safeParse(value);
    return parsed.success ? parsed.data : null;
};

/** The index of Repo and Global skills in Postgres; a scan replaces its place's rows at once. */
export class DrizzleSkillIndex implements SkillIndexRepository {
    constructor(private readonly db: LibraryDatabase) {}

    async replaceRepo(
        workspaceId: string,
        repositoryId: string,
        skills: readonly RepoSkill[],
    ): Promise<void> {
        await this.db.transaction(async (tx) => {
            await tx
                .delete(repoSkills)
                .where(
                    and(
                        eq(repoSkills.workspaceId, workspaceId),
                        eq(repoSkills.repositoryId, repositoryId),
                    ),
                );
            if (skills.length === 0) return;
            await tx.insert(repoSkills).values(
                skills.map((skill) => ({
                    workspaceId,
                    repositoryId,
                    folder: skill.folder,
                    name: skill.name,
                    description: skill.description,
                    invocation: skill.invocation,
                    files: skill.files,
                    skipped: skill.skipped,
                    environment: skill.environment,
                    commit: skill.commit,
                    scannedAt: new Date(skill.scannedAt),
                })),
            );
        });
    }

    async replaceGlobal(
        workspaceId: string,
        workerId: string,
        skills: readonly GlobalSkill[],
    ): Promise<void> {
        await this.db.transaction(async (tx) => {
            await tx
                .delete(globalSkills)
                .where(
                    and(
                        eq(globalSkills.workspaceId, workspaceId),
                        eq(globalSkills.workerId, workerId),
                    ),
                );
            if (skills.length === 0) return;
            await tx.insert(globalSkills).values(
                skills.map((skill) => ({
                    workspaceId,
                    workerId,
                    folder: skill.folder,
                    name: skill.name,
                    description: skill.description,
                    invocation: skill.invocation,
                    files: skill.files,
                    skipped: skill.skipped,
                    environment: skill.environment,
                    scannedAt: new Date(skill.scannedAt),
                })),
            );
        });
    }

    async list(workspaceId: string): Promise<SkillIndex> {
        const [repo, global] = await Promise.all([
            this.db
                .select()
                .from(repoSkills)
                .where(eq(repoSkills.workspaceId, workspaceId))
                .orderBy(asc(repoSkills.folder), asc(repoSkills.repositoryId)),
            this.db
                .select()
                .from(globalSkills)
                .where(eq(globalSkills.workspaceId, workspaceId))
                .orderBy(asc(globalSkills.folder), asc(globalSkills.workerId)),
        ]);
        return {
            repo: repo.map((row) => ({
                repositoryId: row.repositoryId,
                folder: row.folder,
                name: row.name,
                description: row.description,
                invocation: SkillInvocation.parse(row.invocation),
                files: Files.parse(row.files),
                skipped: Skipped.parse(row.skipped),
                environment: environmentOf(row.environment),
                commit: row.commit,
                scannedAt: row.scannedAt.toISOString(),
            })),
            global: global.map((row) => ({
                workerId: row.workerId,
                folder: row.folder,
                name: row.name,
                description: row.description,
                invocation: SkillInvocation.parse(row.invocation),
                files: Files.parse(row.files),
                skipped: Skipped.parse(row.skipped),
                environment: environmentOf(row.environment),
                scannedAt: row.scannedAt.toISOString(),
            })),
        };
    }
}
