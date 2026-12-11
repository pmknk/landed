import { Badge } from '@landed/design-system';
import { BookOpen, GitBranch, Laptop } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../i18n/library-messages';

export interface LocationBadgeProps {
    readonly location: 'landed' | 'repo' | 'global';
    /** The repository's key or the worker's name; unused for Landed. */
    readonly placeName?: string;
}

/** Where a library item lives: Landed, a repository, or a worker's machine. */
export function LocationBadge({ location, placeName = '' }: LocationBadgeProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    if (location === 'landed') {
        return (
            <Badge variant="warn" icon={<BookOpen />}>
                {t('location.landed')}
            </Badge>
        );
    }
    if (location === 'repo') {
        return (
            <Badge variant="info" icon={<GitBranch />}>
                {t('location.repo', { repository: placeName })}
            </Badge>
        );
    }
    return (
        <Badge variant="mod" icon={<Laptop />}>
            {t('location.global', { worker: placeName })}
        </Badge>
    );
}
