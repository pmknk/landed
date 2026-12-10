import type { ProjectRepository } from '@landed/contracts';
import { GitBranch } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PROJECTS_NAMESPACE } from '../i18n/projects-messages';

export interface RepoChipsProps {
    readonly repositories: readonly ProjectRepository[];
    /** One line that cuts what does not fit, for a card; the header wraps instead. */
    readonly compact?: boolean;
}

/**
 * A project's repositories as chips, the primary one first and marked: `api · web · infra`.
 * The header's chips also show each repository's main branch (`api ⎇ main`); a card's compact
 * chips show only the keys. Each chip shows its folder on hover.
 */
export function RepoChips({ repositories, compact = false }: RepoChipsProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const ordered = [...repositories].sort((a, b) => Number(b.primary) - Number(a.primary));
    return (
        <ul
            aria-label={t('repositories.label')}
            className={`flex min-w-0 items-center gap-1.5 ${compact ? 'flex-nowrap overflow-hidden' : 'flex-wrap'}`}
        >
            {ordered.map((repository) => (
                <li
                    key={repository.key}
                    title={repository.folder}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-[6px] border px-1.5 py-px font-mono text-mono-sm ${
                        repository.primary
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
                    {repository.primary && repositories.length > 1 && (
                        <span className="sr-only"> ({t('repositories.primary')})</span>
                    )}
                </li>
            ))}
        </ul>
    );
}
