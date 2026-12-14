import { useQuery } from '@tanstack/react-query';
import { useApiClient, type NavigationSection, type NavigationSubItem } from '@landed/web-shell';
import { FlaskConical, Settings, Ticket, Workflow } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { projectInitial, projectQueries, projectTone } from '../../../entities/project';
import { NewProjectButton, NewProjectButtonLook } from '../../../features/create-project';
import { ProjectSection, projectPagePath } from '../../../shared/config/project-paths';
import { PROJECTS_NAMESPACE } from '../../../shared/i18n/projects-messages';
import { useCanEditProjects } from '../../../shared/lib/useCanEditProjects';

/**
 * "Your projects", for the workspace navigation (ADR 0017): each project with its tile and its
 * pages (Tickets, Pipelines, Settings), and "New project" as
 * the heading's + for an Owner or an Admin. Undefined until the projects are read, so the
 * navigation does not flash an empty section.
 */
export function useProjectNavigation(
    workspaceId: string,
    /** Another domain's pages pinned to a project, after its own (ADR 0017), e.g. web-pages'. */
    pagesOf?: (projectId: string) => readonly NavigationSubItem[],
): NavigationSection | undefined {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const api = useApiClient();
    const canEdit = useCanEditProjects();
    const projects = useQuery(projectQueries.list(api, workspaceId));
    const list = projects.data?.projects;

    return useMemo(() => {
        if (!list) return undefined;
        return {
            id: 'projects',
            heading: t('nav.heading'),
            action: canEdit ? (
                <NewProjectButton workspaceId={workspaceId} look={NewProjectButtonLook.Icon} />
            ) : undefined,
            items: list.map((project) => ({
                id: project.id,
                label: project.name,
                to: projectPagePath(project.id, ProjectSection.Tickets),
                tile: { text: projectInitial(project.name), tone: projectTone(project.key) },
                subItems: [
                    {
                        label: t('nav.tickets'),
                        icon: Ticket,
                        to: projectPagePath(project.id, ProjectSection.Tickets),
                    },
                    {
                        label: t('nav.pipelines'),
                        icon: Workflow,
                        to: projectPagePath(project.id, ProjectSection.Pipeline),
                    },
                    {
                        label: t('nav.tests'),
                        icon: FlaskConical,
                        to: projectPagePath(project.id, ProjectSection.Tests),
                    },
                    {
                        label: t('nav.settings'),
                        icon: Settings,
                        to: projectPagePath(project.id, ProjectSection.Settings),
                    },
                    ...(pagesOf?.(project.id) ?? []),
                ],
            })),
        };
    }, [canEdit, list, pagesOf, t, workspaceId]);
}
