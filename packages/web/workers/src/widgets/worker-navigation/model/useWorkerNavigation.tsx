import { useQuery } from '@tanstack/react-query';
import {
    NavigationItemStatus,
    useApiClient,
    WorkspacePath,
    type NavigationSection,
    type NavigationSubItem,
} from '@landed/web-shell';
import { FolderOpen, LayoutDashboard, SquareTerminal } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { isOnline, workerQueries } from '../../../entities/worker';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';
import { AddWorkerNavButton } from '../ui/AddWorkerNavButton';

/** How often the navigation reads the workers again, to move their dots. */
const REFRESH_INTERVAL_MS = 30_000;

export interface WorkerNavigationOptions {
    readonly workspaceId: string;
    /** The signed-in person: the section lists the workers they added. */
    readonly currentUserId: string;
    /**
     * Another domain's pages under a worker (ADR 0017), e.g. web-pages' pages from its folders;
     * with it, the worker shows "Pages" with how many, then each page.
     */
    readonly pagesOf?: (workerId: string) => readonly NavigationSubItem[];
    /** Where a worker's "Pages" leads; without it there is no "Pages" entry. */
    readonly pagesPath?: (workerId: string) => string;
    /** How many pages the worker's Pages tab lists; without it, how many `pagesOf` gives. */
    readonly pagesCountOf?: (workerId: string) => number;
}

/**
 * "Workers", for the workspace navigation (ADR 0017): the person's own workers, each with its
 * online dot (hollow and grey with "offline" while it is away) and, opened, Overview, Terminal
 * (only when the worker was started with `--allow-terminal`; it is theirs, so they may open
 * it), Pages and its pages; "All workers" with how many the workspace has; and "+" which opens
 * the add-worker dialog. Undefined until the workers are read.
 */
export function useWorkerNavigation({
    workspaceId,
    currentUserId,
    pagesOf,
    pagesPath,
    pagesCountOf,
}: WorkerNavigationOptions): NavigationSection | undefined {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const api = useApiClient();
    const workers = useQuery({
        ...workerQueries.list(api, workspaceId),
        refetchInterval: REFRESH_INTERVAL_MS,
    }).data?.workers;

    return useMemo(() => {
        if (!workers) return undefined;
        const base = (id: string) => `${WorkspacePath.Workers}/${encodeURIComponent(id)}`;
        const own = workers.filter(({ createdBy }) => createdBy === currentUserId);
        return {
            id: 'workers',
            heading: t('nav.heading'),
            action: <AddWorkerNavButton workspaceId={workspaceId} />,
            items: own.map((worker) => {
                const online = isOnline(worker);
                const pages = pagesOf?.(worker.id) ?? [];
                const subItems: NavigationSubItem[] = [
                    { label: t('nav.overview'), icon: LayoutDashboard, to: base(worker.id) },
                ];
                if (worker.terminal) {
                    subItems.push({
                        label: t('nav.terminal'),
                        icon: SquareTerminal,
                        to: `${base(worker.id)}/terminal`,
                    });
                }
                if (pagesPath) {
                    subItems.push({
                        label: t('nav.pages'),
                        icon: FolderOpen,
                        to: pagesPath(worker.id),
                        count: pagesCountOf?.(worker.id) ?? pages.length,
                    });
                }
                subItems.push(...pages);
                return {
                    id: worker.id,
                    label: worker.name,
                    to: base(worker.id),
                    status: online ? NavigationItemStatus.Online : NavigationItemStatus.Offline,
                    note: online ? undefined : t('nav.offline'),
                    subItems,
                };
            }),
            footer: { label: t('nav.all'), to: WorkspacePath.Workers, count: workers.length },
        };
    }, [currentUserId, pagesCountOf, pagesOf, pagesPath, t, workers, workspaceId]);
}
