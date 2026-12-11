import { Badge } from '@landed/design-system';
import { BookOpen, GitBranch, Laptop } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import type { CatalogSkill } from '../model/skill-catalog';

export interface SkillLocationBadgeProps {
    readonly skill: CatalogSkill;
}

/** Where a skill lives: `Landed`, `Repo · hortus` or `Global · MacBook Pro`. */
export function SkillLocationBadge({ skill }: SkillLocationBadgeProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    if (skill.location === 'landed') {
        return (
            <Badge variant="warn" icon={<BookOpen />}>
                {t('location.landed')}
            </Badge>
        );
    }
    if (skill.location === 'repo') {
        return (
            <Badge variant="info" icon={<GitBranch />}>
                {t('location.repo', { repository: skill.repositoryKey })}
            </Badge>
        );
    }
    return (
        <Badge variant="mod" icon={<Laptop />}>
            {t('location.global', { worker: skill.workerName })}
        </Badge>
    );
}
