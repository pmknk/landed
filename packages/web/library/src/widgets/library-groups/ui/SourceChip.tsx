import { Badge } from '@landed/design-system';
import { BookOpen, GitBranch, Laptop } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import type { LibrarySource } from '../model/library-group';

export interface SourceChipProps {
    readonly source: LibrarySource;
}

/**
 * Where an item comes from, compact: `Landed`, the repository's key or the worker's name, in
 * the colours the library gives each place. Its words say which (the icon only repeats it),
 * with the kind of place for screen readers.
 */
export function SourceChip({ source }: SourceChipProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    if (source.location === 'landed') {
        return (
            <Badge variant="warn" icon={<BookOpen />}>
                {t('location.landed')}
            </Badge>
        );
    }
    const repo = source.location === 'repo';
    return (
        <Badge variant={repo ? 'info' : 'mod'} icon={repo ? <GitBranch /> : <Laptop />}>
            <span className="sr-only">
                {t(repo ? 'groups.sourceRepo' : 'groups.sourceMachine')}{' '}
            </span>
            {source.name}
        </Badge>
    );
}
