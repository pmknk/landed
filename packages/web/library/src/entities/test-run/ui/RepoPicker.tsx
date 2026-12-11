import { useQuery } from '@tanstack/react-query';
import type { Repository } from '@landed/contracts';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { useApiClient } from '@landed/web-shell';
import { isOnline, workerQueries } from '@landed/web-workers';
import { useEffect, useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { testRunQueries } from '../api/test-run.queries';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import type { RepoPlace } from '../model/useRepoJob';

export interface RepoPickerProps {
    readonly workspaceId: string;
    readonly value: RepoPlace;
    readonly onChange: (value: RepoPlace) => void;
    readonly disabled?: boolean;
}

/**
 * A workspace repository, and the worker whose folder of it is read — offered only when the
 * repository is on several workers; an online one is picked by default. Says when the
 * workspace has no repository, or none of its workers with a folder of it is online.
 */
export function RepoPicker({ workspaceId, value, onChange, disabled = false }: RepoPickerProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const repoLabel = useId();
    const workerLabel = useId();
    const repositories = useQuery(testRunQueries.repositories(api, workspaceId));
    const workers = useQuery({ ...workerQueries.list(api, workspaceId), refetchInterval: 10_000 });
    const list = useMemo(() => repositories.data?.repositories ?? [], [repositories.data]);
    const repository: Repository | undefined = list.find(({ id }) => id === value.repositoryId);
    const allWorkers = workers.data?.workers ?? [];
    const located = allWorkers.filter((worker) =>
        repository?.locations.some(({ workerId }) => workerId === worker.id),
    );
    const firstOnline = located.find(isOnline)?.id ?? null;

    useEffect(() => {
        if (value.repositoryId === null && list[0] !== undefined) {
            onChange({ repositoryId: list[0].id, workerId: null });
        }
    }, [list, value.repositoryId, onChange]);
    useEffect(() => {
        const current = located.find(({ id }) => id === value.workerId);
        if ((current === undefined || !isOnline(current)) && firstOnline !== value.workerId) {
            if (firstOnline !== null || value.workerId !== null) {
                onChange({ ...value, workerId: firstOnline });
            }
        }
    }, [located, firstOnline, value, onChange]);

    if (repositories.data && list.length === 0) {
        return <p className="text-small text-warn-text">{t('repoImport.noRepositories')}</p>;
    }
    return (
        <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
                <span id={repoLabel} className="text-label">
                    {t('repoImport.repository')}
                </span>
                <Select
                    value={value.repositoryId ?? undefined}
                    disabled={disabled}
                    onValueChange={(repositoryId) => onChange({ repositoryId, workerId: null })}
                >
                    <SelectTrigger aria-labelledby={repoLabel}>
                        <SelectValue placeholder={t('repoImport.pickRepository')} />
                    </SelectTrigger>
                    <SelectContent>
                        {list.map((one) => (
                            <SelectItem key={one.id} value={one.id}>
                                {one.name || one.key}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>
            <div className="flex flex-col gap-1.5">
                <span id={workerLabel} className="text-label">
                    {t('repoImport.worker')}
                </span>
                {repository !== undefined && located.length === 0 ? (
                    <p className="text-small text-warn-text">{t('repoImport.noFolder')}</p>
                ) : repository !== undefined && firstOnline === null ? (
                    <p className="text-small text-warn-text">{t('repoImport.noWorkerOnline')}</p>
                ) : located.length === 1 ? (
                    <p className="flex h-9 items-center text-text-2" aria-labelledby={workerLabel}>
                        {located[0]?.name}
                    </p>
                ) : (
                    <Select
                        value={value.workerId ?? undefined}
                        disabled={disabled}
                        onValueChange={(workerId) => onChange({ ...value, workerId })}
                    >
                        <SelectTrigger aria-labelledby={workerLabel}>
                            <SelectValue placeholder={t('repoImport.pickWorker')} />
                        </SelectTrigger>
                        <SelectContent>
                            {located.map((worker) => (
                                <SelectItem
                                    key={worker.id}
                                    value={worker.id}
                                    disabled={!isOnline(worker)}
                                >
                                    {isOnline(worker)
                                        ? worker.name
                                        : t('testRun.offlineWorker', { name: worker.name })}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                )}
            </div>
        </div>
    );
}

/** The repository's display name, by id. */
export function useRepositoryName(workspaceId: string, repositoryId: string | null): string | null {
    const api = useApiClient();
    const repositories = useQuery(testRunQueries.repositories(api, workspaceId));
    const repository = repositories.data?.repositories.find(({ id }) => id === repositoryId);
    return repository === undefined ? null : repository.name || repository.key;
}

/** An online worker with a folder of the repository, for a job on it; null while none is. */
export function useOnlineWorkerFor(
    workspaceId: string,
    repositoryId: string | null,
): string | null {
    const api = useApiClient();
    const repositories = useQuery(testRunQueries.repositories(api, workspaceId));
    const workers = useQuery({ ...workerQueries.list(api, workspaceId), refetchInterval: 10_000 });
    const repository = repositories.data?.repositories.find(({ id }) => id === repositoryId);
    const worker = (workers.data?.workers ?? []).find(
        (one) => isOnline(one) && repository?.locations.some(({ workerId }) => workerId === one.id),
    );
    return worker?.id ?? null;
}

/**
 * Picks the online worker a repository job runs on: `preferred` (e.g. the worker that wrote a
 * change, whose folder has its branch) when it is online with a folder of the repository,
 * else the first such worker; null when none is online.
 */
export function useRepoWorkerPicker(workspaceId: string) {
    const api = useApiClient();
    const repositories = useQuery(testRunQueries.repositories(api, workspaceId));
    const workers = useQuery({ ...workerQueries.list(api, workspaceId), refetchInterval: 10_000 });
    return (repositoryId: string, preferred?: string | null): string | null => {
        const repository = repositories.data?.repositories.find(({ id }) => id === repositoryId);
        const usable = (workers.data?.workers ?? []).filter(
            (one) =>
                isOnline(one) && repository?.locations.some(({ workerId }) => workerId === one.id),
        );
        return (usable.find(({ id }) => id === preferred) ?? usable[0])?.id ?? null;
    };
}
