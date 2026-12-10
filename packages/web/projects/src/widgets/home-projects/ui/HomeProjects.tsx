import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { COMMON_NAMESPACE, useApiClient, WorkspacePath } from '@landed/web-shell';
import { FolderGit2 } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ProjectTile, projectQueries } from '../../../entities/project';
import { ProjectSection, projectPagePath } from '../../../shared/config/project-paths';
import { PROJECTS_NAMESPACE } from '../../../shared/i18n/projects-messages';

/** How many projects the panel lists before "and N more". */
const SHOWN = 4;

export interface HomeProjectsProps {
    readonly workspaceId: string;
}

/**
 * The home's "Projects" panel (ADR 0017): the first projects by name, each with its key and
 * folder and linking to it, or, until there is one, what a project is. "Go to Projects" leads
 * to them all.
 */
export function HomeProjects({ workspaceId }: HomeProjectsProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const headingId = useId();
    const api = useApiClient();
    const projects = useQuery(projectQueries.list(api, workspaceId));
    const list = projects.data?.projects;

    let content;
    if (list && list.length > 0) {
        content = (
            <ul className="flex flex-col">
                {list.slice(0, SHOWN).map((project) => (
                    <li key={project.id} className="border-b border-line last:border-b-0">
                        <Link
                            to={projectPagePath(project.id, ProjectSection.Tickets)}
                            className="flex items-center gap-3 px-4 py-3 text-foreground no-underline transition-colors hover:bg-muted-bg"
                        >
                            <ProjectTile project={project} />
                            <span className="flex min-w-0 flex-col">
                                <span className="truncate font-semibold">{project.name}</span>
                                <span className="truncate font-mono text-mono-sm text-muted-foreground">
                                    {project.key} ·{' '}
                                    {project.repositories.map(({ key }) => key).join(' · ')}
                                </span>
                            </span>
                        </Link>
                    </li>
                ))}
                {list.length > SHOWN && (
                    <li className="px-4 py-2.5 text-small text-muted-foreground">
                        {t('home.more', { count: list.length - SHOWN })}
                    </li>
                )}
            </ul>
        );
    } else if (list) {
        content = (
            <div className="flex items-start gap-3.5 px-4 py-4">
                <span
                    aria-hidden="true"
                    className="flex size-10 shrink-0 items-center justify-center rounded-[10px] border border-dashed border-line-3 bg-background text-muted-foreground"
                >
                    <FolderGit2 className="size-4.5" strokeWidth={2} />
                </span>
                <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="font-semibold">{t('home.empty')}</p>
                    <p className="text-small text-muted-foreground">{t('home.text')}</p>
                </div>
            </div>
        );
    } else {
        content = (
            <div aria-busy="true" className="px-4 py-4">
                <p className="sr-only">{tCommon('pending')}</p>
                <span aria-hidden="true" className="m-skel block h-10 w-full rounded-box" />
            </div>
        );
    }

    return (
        <section
            aria-labelledby={headingId}
            className="flex min-w-0 flex-col overflow-hidden rounded-box border border-line bg-surface"
        >
            <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5">
                <h2 id={headingId} className="text-h2">
                    {t('home.heading')}
                </h2>
                <Link to={WorkspacePath.Projects} className="text-small">
                    {t('home.all')}
                </Link>
            </div>
            {content}
        </section>
    );
}
