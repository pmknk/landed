import { useQuery } from '@tanstack/react-query';
import { MAX_PROJECT_REPOSITORIES, repositoryLabelOf } from '@landed/contracts';
import {
    Button,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { useApiClient } from '@landed/web-shell';
import { ArrowUp, GitBranch, Plus, X } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PROJECTS_NAMESPACE } from '../../../shared/i18n/projects-messages';
import { repositoryQueries } from '../api/repository.queries';
import { NewRepositoryDialog } from './NewRepositoryDialog';

export interface RepositoryPickerProps {
    readonly workspaceId: string;
    /** The chosen repositories' ids, in order: the first is the primary one. */
    readonly value: readonly string[];
    readonly onChange: (ids: string[]) => void;
    /** Whether the person may change them; read-only otherwise. */
    readonly canEdit: boolean;
    /** Whether it offers "New repository" (Owners and Admins); `canEdit` by default. */
    readonly canCreate?: boolean;
    /** The id of the text that describes the picker, e.g. its hint. */
    readonly describedBy?: string;
}

/**
 * An ordered pick of the workspace's repositories: the chosen ones as rows (key, name and main
 * branch; the first one marked primary, each with "Make primary" and Remove), then a select to
 * add another and "New repository", which creates one and picks it. None is fine: a project
 * without repositories runs work without code.
 */
export function RepositoryPicker({
    workspaceId,
    value,
    onChange,
    canEdit,
    canCreate = canEdit,
    describedBy,
}: RepositoryPickerProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const api = useApiClient();
    const repositories = useQuery(repositoryQueries.list(api, workspaceId));
    const [creating, setCreating] = useState(false);
    const addId = useId();
    const all = repositories.data?.repositories ?? [];
    const chosen = value.flatMap((id) => all.filter((repository) => repository.id === id));
    const free = all.filter(({ id }) => !value.includes(id));
    const full = value.length >= MAX_PROJECT_REPOSITORIES;

    return (
        <div className="flex flex-col gap-2.5" aria-describedby={describedBy}>
            {chosen.length === 0 ? (
                <p className="rounded-ctl border border-dashed border-line-3 px-3.5 py-2.5 text-small text-text-2">
                    {t('repositories.noneChosen')}
                </p>
            ) : (
                <ol aria-label={t('repositories.chosenLabel')} className="flex flex-col gap-1.5">
                    {chosen.map((repository, index) => (
                        <li
                            key={repository.id}
                            className="flex min-h-10 items-center gap-2.5 rounded-ctl border border-line bg-background px-3 py-1.5"
                        >
                            <span className="font-mono text-mono-sm text-foreground">
                                {repository.key}
                            </span>
                            <span className="min-w-0 flex-1 truncate text-small text-muted-foreground">
                                {repositoryLabelOf(repository) === repository.key
                                    ? ''
                                    : repositoryLabelOf(repository)}
                                <span className="ms-2 inline-flex items-center gap-0.5">
                                    <GitBranch aria-hidden="true" className="size-3" />
                                    <span className="sr-only">
                                        {t('repositories.mainBranch')}:{' '}
                                    </span>
                                    {repository.mainBranch}
                                </span>
                            </span>
                            {index === 0 ? (
                                <span className="rounded-[5px] border border-line-2 px-1.5 text-small text-text-2">
                                    {t('repositories.primary')}
                                </span>
                            ) : (
                                canEdit && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="size-8 p-0 text-muted-foreground"
                                        aria-label={t('repositories.makePrimary', {
                                            key: repository.key,
                                        })}
                                        title={t('repositories.makePrimary', {
                                            key: repository.key,
                                        })}
                                        onClick={() =>
                                            onChange([
                                                repository.id,
                                                ...value.filter((id) => id !== repository.id),
                                            ])
                                        }
                                    >
                                        <ArrowUp aria-hidden="true" />
                                    </Button>
                                )
                            )}
                            {canEdit && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="size-8 p-0 text-muted-foreground"
                                    aria-label={t('repositories.remove', { key: repository.key })}
                                    onClick={() =>
                                        onChange(value.filter((id) => id !== repository.id))
                                    }
                                >
                                    <X aria-hidden="true" />
                                </Button>
                            )}
                        </li>
                    ))}
                </ol>
            )}
            {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                    {free.length > 0 && !full && (
                        <Select
                            value=""
                            onValueChange={(id) => {
                                if (id !== '') onChange([...value, id]);
                            }}
                        >
                            <SelectTrigger
                                id={addId}
                                className="w-64"
                                aria-label={t('repositories.add')}
                            >
                                <SelectValue placeholder={t('repositories.addPlaceholder')} />
                            </SelectTrigger>
                            <SelectContent>
                                {free.map((repository) => (
                                    <SelectItem key={repository.id} value={repository.id}>
                                        <span className="font-mono text-mono-sm">
                                            {repository.key}
                                        </span>
                                        {repositoryLabelOf(repository) !== repository.key && (
                                            <span className="ms-2 text-muted-foreground">
                                                {repositoryLabelOf(repository)}
                                            </span>
                                        )}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    )}
                    {!full && canCreate && (
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => setCreating(true)}
                        >
                            <Plus aria-hidden="true" />
                            {t('repositories.new')}
                        </Button>
                    )}
                    {full && (
                        <p className="text-small text-muted-foreground">{t('repositories.max')}</p>
                    )}
                </div>
            )}
            <NewRepositoryDialog
                workspaceId={workspaceId}
                open={creating}
                onOpenChange={setCreating}
                onCreated={(repository) => onChange([...value, repository.id])}
            />
        </div>
    );
}
