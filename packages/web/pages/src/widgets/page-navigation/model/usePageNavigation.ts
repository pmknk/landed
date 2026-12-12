import { useQuery } from '@tanstack/react-query';
import type { PageSummary } from '@landed/contracts';
import {
    useApiClient,
    type NavigationItem,
    type NavigationSection,
    type NavigationSubItem,
} from '@landed/web-shell';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { navIconOf, navLabelOf, pageQueries } from '../../../entities/page';
import { pagePath, workerPagesPath } from '../../../shared/config/page-paths';
import { PAGES_NAMESPACE } from '../../../shared/i18n/pages-messages';

/** How often the navigation reads the pages again. */
const REFRESH_INTERVAL_MS = 30_000;

export interface PageNavigation {
    /** A worker's pages shown under it (approved ones only). */
    readonly workerPages: (workerId: string) => readonly NavigationSubItem[];
    /** Where a worker's "Pages" leads. */
    readonly workerPagesPath: (workerId: string) => string;
    /** How many pages come from a worker (its Pages tab lists them all, approved or not). */
    readonly workerPagesCount: (workerId: string) => number;
    /** A project's pinned pages, after its own pages. */
    readonly projectPages: (projectId: string) => readonly NavigationSubItem[];
    /** "Workspace pages": the pages pinned to the workspace; hidden while there is none. */
    readonly workspaceSection: NavigationSection;
}

const subItem = (page: PageSummary): NavigationSubItem => ({
    label: navLabelOf(page),
    to: pagePath(page.id),
    icon: navIconOf(page),
});

/**
 * Pages in the workspace navigation (ADR 0017): under their worker, in projects, and in
 * "Workspace pages". Only pages with an approved version show there.
 */
export function usePageNavigation(workspaceId: string): PageNavigation {
    const { t } = useTranslation(PAGES_NAMESPACE);
    const api = useApiClient();
    const pages = useQuery({
        ...pageQueries.list(api, workspaceId),
        refetchInterval: REFRESH_INTERVAL_MS,
    }).data?.pages;
    const shown = useMemo(
        () => (pages ?? []).filter((page) => page.approvedVersion !== null),
        [pages],
    );

    const workerPages = useCallback(
        (workerId: string) =>
            shown
                .filter((page) => page.placements.onWorker && page.workerId === workerId)
                .map(subItem),
        [shown],
    );
    const workerPagesCount = useCallback(
        (workerId: string) => (pages ?? []).filter((page) => page.workerId === workerId).length,
        [pages],
    );
    const projectPages = useCallback(
        (projectId: string) =>
            shown.filter((page) => page.placements.projectIds.includes(projectId)).map(subItem),
        [shown],
    );
    const workspaceSection = useMemo<NavigationSection>(
        () => ({
            id: 'workspace-pages',
            heading: t('nav.workspacePages'),
            hideWhenEmpty: true,
            items: shown
                .filter((page) => page.placements.workspace)
                .map(
                    (page): NavigationItem => ({
                        id: page.id,
                        label: navLabelOf(page),
                        to: pagePath(page.id),
                        icon: navIconOf(page),
                    }),
                ),
        }),
        [shown, t],
    );
    return { workerPages, workerPagesPath, workerPagesCount, projectPages, workspaceSection };
}
