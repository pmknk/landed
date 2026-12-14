import { useQuery } from '@tanstack/react-query';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { useApiClient } from '@landed/web-shell';
import { isOnline, workerQueries } from '@landed/web-workers';
import { useEffect, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { testRunQueries } from '../api/test-run.queries';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

/** Where a test runs: a worker that is online, and a project's folder or a temporary one. */
export interface TestPlace {
    readonly workerId: string | null;
    readonly projectId: string | null;
}

/** The value of "Temporary folder" in the project select. */
const TEMP = 'temp';

export interface TestTargetProps {
    readonly workspaceId: string;
    readonly value: TestPlace;
    readonly onChange: (value: TestPlace) => void;
    /** Whether to offer a project's folder (agents); else a temporary folder. */
    readonly withProject?: boolean;
    readonly disabled?: boolean;
    /** Only this worker may run it (an agent of that machine's `~/.claude`). */
    readonly onlyWorkerId?: string;
}

/**
 * The worker a test runs on (only online ones can be picked; the first one online is picked at
 * first) and, for agents, the project whose folder it runs in or a temporary folder.
 */
export function TestTarget({
    workspaceId,
    value,
    onChange,
    withProject = false,
    disabled = false,
    onlyWorkerId,
}: TestTargetProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const workerLabel = useId();
    const projectLabel = useId();
    const workers = useQuery({ ...workerQueries.list(api, workspaceId), refetchInterval: 10_000 });
    const projects = useQuery({
        ...testRunQueries.projects(api, workspaceId),
        enabled: withProject,
    });
    const list = (workers.data?.workers ?? []).filter(
        (worker) => onlyWorkerId === undefined || worker.id === onlyWorkerId,
    );
    const online = list.filter(isOnline);
    const firstOnline = online[0]?.id ?? null;

    useEffect(() => {
        if (value.workerId === null && firstOnline !== null) {
            onChange({ ...value, workerId: firstOnline });
        }
    }, [firstOnline, value, onChange]);

    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
                <span id={workerLabel} className="w-16 flex-none text-small text-muted-foreground">
                    {t('testRun.worker')}
                </span>
                {list.length === 0 || online.length === 0 ? (
                    <p className="text-small text-warn-text">{t('testRun.noWorkerOnline')}</p>
                ) : (
                    <Select
                        value={value.workerId ?? undefined}
                        disabled={disabled}
                        onValueChange={(workerId) => onChange({ ...value, workerId })}
                    >
                        <SelectTrigger aria-labelledby={workerLabel} className="min-w-0 flex-1">
                            <SelectValue placeholder={t('testRun.pickWorker')} />
                        </SelectTrigger>
                        <SelectContent>
                            {list.map((worker) => (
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
            {withProject && (
                <div className="flex items-center gap-2">
                    <span
                        id={projectLabel}
                        className="w-16 flex-none text-small text-muted-foreground"
                    >
                        {t('testRun.project')}
                    </span>
                    <Select
                        value={value.projectId ?? TEMP}
                        disabled={disabled}
                        onValueChange={(projectId) =>
                            onChange({ ...value, projectId: projectId === TEMP ? null : projectId })
                        }
                    >
                        <SelectTrigger aria-labelledby={projectLabel} className="min-w-0 flex-1">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={TEMP}>{t('testRun.tempFolder')}</SelectItem>
                            {(projects.data?.projects ?? []).map((project) => (
                                <SelectItem key={project.id} value={project.id}>
                                    {project.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            )}
        </div>
    );
}
