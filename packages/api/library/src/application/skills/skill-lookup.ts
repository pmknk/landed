import { SkillId } from '@landed/contracts';
import { SkillNotFound } from '../../domain/library.errors';
import type { SkillRepository } from '../../domain/ports/skill.repository';
import type { Skill } from '../../domain/skill/skill.aggregate';

/** The workspace's skill with this id; throws `SkillNotFound` when it has none. */
export async function skillOf(
    skills: SkillRepository,
    input: { workspaceId: string; skillId: string },
): Promise<Skill> {
    // Postgres would fail on a malformed id with its own error (22P02).
    if (!SkillId.safeParse(input.skillId).success) throw new SkillNotFound();
    const skill = await skills.get(input.workspaceId, input.skillId);
    if (skill === null) throw new SkillNotFound();
    return skill;
}
