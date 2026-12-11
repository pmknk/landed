import type { Skill as SkillView } from '@landed/contracts';
import type { Skill } from '../../domain/skill/skill.aggregate';

/** The skill as the web app reads it. */
export function viewOf(skill: Skill): SkillView {
    return {
        ...skill.settings,
        id: skill.id,
        version: skill.version,
        createdAt: skill.createdAt.toISOString(),
        updatedAt: skill.updatedAt.toISOString(),
    };
}
