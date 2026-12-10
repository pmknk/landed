import { repositoryLabelOf } from '@landed/contracts';
import { GitBranch } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PROJECTS_NAMESPACE } from '../../../shared/i18n/projects-messages';

/** What a chip shows of a repository. */
export interface RepoChip {
    readonly key: string;
    readonly name: string;
    readonly mainBranch: string;
}

export interface RepoChipsProps {
    /** In order: the first one is the primary one. */
    readonly repositories: readonly RepoChip[];
    /** One line that cuts what does not fit, for a card; the header wraps instead. */
    readonly compact?: boolean;
}

/**
 * A project's default repositories as chips, the primary one first and marked:
 * `api · web · infra`. The header's chips also show each repository's main branch
 * (`api ⎇ main`); a card's compact chips show only the keys. Each chip shows its name on hover.
 * Without any, "No repositories".
 */
export function RepoChips({ repositories, compact = false }: RepoChipsProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    if (repositories.length === 0) {
        return <p className="text-small text-muted-foreground">{t('repositories.none')}</p>;
    }
    return (
        <ul
            aria-label={t('repositories.label')}
            className={`flex min-w-0 items-center gap-1.5 ${compact ? 'flex-nowrap overflow-hidden' : 'flex-wrap'}`}
        >
            {repositories.map((repository, index) => (
                <li
                    key={repository.key}
                    title={repositoryLabelOf(repository)}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-[6px] border px-1.5 py-px font-mono text-mono-sm ${
                        index === 0
                            ? 'border-line-3 text-foreground'
                            : 'border-line-2 text-muted-foreground'
                    }`}
                >
                    {repository.key}
                    {!compact && (
                        <span className="inline-flex items-center gap-0.5 text-muted-foreground">
                            <GitBranch aria-hidden="true" className="size-3" />
                            <span className="sr-only">{t('repositories.mainBranch')}: </span>
                            {repository.mainBranch}
                        </span>
                    )}
                    {index === 0 && repositories.length > 1 && (
                        <span className="sr-only"> ({t('repositories.primary')})</span>
                    )}
                </li>
            ))}
        </ul>
    );
}
