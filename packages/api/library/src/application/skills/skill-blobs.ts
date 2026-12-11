import { UnknownSkillBlob } from '../../domain/library.errors';
import type { SkillBlobStore } from '../../domain/ports/skill-blob-store';
import type { Skill } from '../../domain/skill/skill.aggregate';

/** Throws `UnknownSkillBlob` unless the workspace has the bytes of every binary file. */
export async function assertBlobsExist(blobs: SkillBlobStore, skill: Skill): Promise<void> {
    const shas = skill.blobShas;
    if (shas.length === 0) return;
    const known = await blobs.existing(skill.workspaceId, shas);
    if (shas.some((sha) => !known.has(sha))) throw new UnknownSkillBlob();
}
