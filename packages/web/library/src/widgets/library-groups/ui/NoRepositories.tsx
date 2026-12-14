import { Link } from '@tanstack/react-router';
import { Button } from '@landed/design-system';
import { ArrowRight, GitBranch } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { ICON_TILE } from '../../../shared/ui/text-styles';
import { EmptyInset } from './EmptyInset';

export interface NoRepositoriesProps {
    /** What Landed reads from a repository on this page. */
    readonly text: string;
}

/** The Repositories section of a workspace without any: what it would show, and where to add one. */
export function NoRepositories({ text }: NoRepositoriesProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <EmptyInset
            icon={
                <span
                    aria-hidden="true"
                    className={`${ICON_TILE} size-7 rounded-[8px] bg-info-bg text-info-text`}
                >
                    <GitBranch className="size-3.5" strokeWidth={1.9} />
                </span>
            }
            title={t('groups.noRepositories')}
            text={text}
            action={
                <Button asChild variant="secondary" size="sm">
                    <Link to="/repositories">
                        <ArrowRight aria-hidden="true" className="size-3.5!" />
                        {t('groups.goToRepositories')}
                    </Link>
                </Button>
            }
        />
    );
}
