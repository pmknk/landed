import { createHash } from 'node:crypto';
import type { Clock } from '@landed/kernel';
import {
    MAX_SKILL_BINARY_BYTES,
    SkillBlobSha,
    type GlobalScan,
    type GlobalSkill,
    type RepoScan,
    type RepoSkill,
    type SkillBlobRef,
    type SkillIndex,
    type UploadSkillBlobInput,
} from '@landed/contracts';
import { SkillNotFound } from '../../domain/library.errors';
import type { SkillBlobStore } from '../../domain/ports/skill-blob-store';
import type { SkillIndexRepository } from '../../domain/ports/skill-index';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor, assertMember } from '../access/library-access';

// The index of Repo and Global skills, and the bytes of Landed skills' binary files.

/** Every Repo and Global skill of the workspace, for any of its members. */
export class GetSkillIndex {
    constructor(private readonly deps: { index: SkillIndexRepository; workspaces: Workspaces }) {}

    async execute(input: { userId: string; workspaceId: string }): Promise<SkillIndex> {
        await assertMember(this.deps.workspaces, input, () => new SkillNotFound());
        return this.deps.index.list(input.workspaceId);
    }
}

/**
 * A `scanRepo` finished: the repository's Repo skills are what its main branch has now. Called
 * by Landed itself with the job's workspace and repository, never by a person.
 */
export class RecordRepoScan {
    constructor(private readonly deps: { index: SkillIndexRepository; clock: Clock }) {}

    async execute(input: {
        workspaceId: string;
        repositoryId: string;
        scan: RepoScan;
    }): Promise<void> {
        const scannedAt = this.deps.clock.now().toISOString();
        const skills: RepoSkill[] = input.scan.skills.map((skill) => ({
            repositoryId: input.repositoryId,
            folder: skill.folder,
            name: skill.name,
            description: skill.description,
            invocation: skill.invocation,
            files: skill.files,
            skipped: skill.skipped,
            commit: skill.commit,
            scannedAt,
        }));
        await this.deps.index.replaceRepo(input.workspaceId, input.repositoryId, skills);
    }
}

/**
 * A `scanGlobal` finished: the worker machine's Global skills are what its `~/.claude/skills`
 * has now. Called by Landed itself, never by a person.
 */
export class RecordGlobalScan {
    constructor(private readonly deps: { index: SkillIndexRepository; clock: Clock }) {}

    async execute(input: {
        workspaceId: string;
        workerId: string;
        scan: GlobalScan;
    }): Promise<void> {
        const scannedAt = this.deps.clock.now().toISOString();
        const skills: GlobalSkill[] = input.scan.skills.map((skill) => ({
            workerId: input.workerId,
            folder: skill.folder,
            name: skill.name,
            description: skill.description,
            invocation: skill.invocation,
            files: skill.files,
            skipped: skill.skipped,
            scannedAt,
        }));
        await this.deps.index.replaceGlobal(input.workspaceId, input.workerId, skills);
    }
}

/** A worker stopped showing its machine's skills (or was removed): its index rows go. */
export class ForgetGlobalSkills {
    constructor(private readonly deps: { index: SkillIndexRepository }) {}

    execute(input: { workspaceId: string; workerId: string }): Promise<void> {
        return this.deps.index.replaceGlobal(input.workspaceId, input.workerId, []);
    }
}

/**
 * An Owner or an Admin uploads a binary file's bytes for a skill (an image, a font, a zip):
 * stored once under their SHA-256, which the skill's file then names. At most
 * `MAX_SKILL_BINARY_BYTES`.
 */
export class UploadSkillBlob {
    constructor(
        private readonly deps: { blobs: SkillBlobStore; workspaces: Workspaces; clock: Clock },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        upload: UploadSkillBlobInput;
    }): Promise<SkillBlobRef> {
        await assertEditor(this.deps.workspaces, input, () => new SkillNotFound());
        const bytes = Buffer.from(input.upload.data, 'base64');
        if (bytes.length > MAX_SKILL_BINARY_BYTES) throw new SkillNotFound();
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        await this.deps.blobs.put(input.workspaceId, sha256, bytes, this.deps.clock.now());
        return { sha256, size: bytes.length };
    }
}

/**
 * The bytes of a binary skill file: for any member (`userId`), or for Landed's own work (a
 * worker of the workspace writing a run's plugin or an export) without one. `SkillNotFound`
 * when the workspace has no such bytes.
 */
export class GetSkillBlob {
    constructor(private readonly deps: { blobs: SkillBlobStore; workspaces: Workspaces }) {}

    async execute(input: {
        userId: string | null;
        workspaceId: string;
        sha256: string;
    }): Promise<Uint8Array> {
        if (input.userId !== null) {
            await assertMember(
                this.deps.workspaces,
                { userId: input.userId, workspaceId: input.workspaceId },
                () => new SkillNotFound(),
            );
        }
        if (!SkillBlobSha.safeParse(input.sha256).success) throw new SkillNotFound();
        const bytes = await this.deps.blobs.get(input.workspaceId, input.sha256);
        if (bytes === null) throw new SkillNotFound();
        return bytes;
    }
}
