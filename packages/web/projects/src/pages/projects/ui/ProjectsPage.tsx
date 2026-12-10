import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { Project, WorkerSummary } from '@landed/contracts';
import { Badge, Button } from '@landed/design-system';
import { useShownWorkspace } from '@landed/web-onboarding';
import {
    COMMON_NAMESPACE,
    LoadFailed,
    WorkspacePath,
    useApiClient,
    useDocumentTitle,
} from '@landed/web-shell';
import { workerQueries } from '@landed/web-workers';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ProjectTile, projectQueries } from '../../../entities/project';
import { NewProjectButton, NewProjectButtonLook } from '../../../features/create-project';
import { ProjectSection, projectPagePath } from '../../../shared/config/project-paths';
import { PROJECTS_NAMESPACE } from '../../../shared/i18n/projects-messages';
import { useCanEditProjects } from '../../../shared/lib/useCanEditProjects';
import { ProjectsDrawing } from '../../../shared/ui/ProjectsDrawing';
import { WorkerDot } from '../../../shared/ui/WorkerDot';

/** How often the workers' statuses are read again while the page is open. */
const WORKER_POLL_MS = 30_000;

export interface ProjectsPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
}

/**
 * `/projects`: the `h1` "Projects", what a project is and "New project" (for an Owner or an
 * Admin), then a card per project — its tile, name (the link to it) and folder, its worker with
 * its status (or "Needs a worker"), its key and description — and a dashed "New project" card.
 * Without projects, what a project is, and "New project", or "Go to Workers" while the
 * workspace has no worker. Titled "Projects – Landed".
 */
export function ProjectsPage({ workspaceId }: ProjectsPageProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    useDocumentTitle(t('projects.title'));
    const api = useApiClient();
    const workspace = useShownWorkspace();
    const canEdit = useCanEditProjects();
    const reasonId = useId();
    const projects = useQuery(projectQueries.list(api, workspaceId));
    const workers = useQuery({
        ...workerQueries.list(api, workspaceId),
        refetchInterval: WORKER_POLL_MS,
    });
    const list = projects.data?.projects;
    const workerList = workers.data?.workers;
    const disabledReasonId = canEdit ? undefined : reasonId;

    let content;
    if (list && list.length === 0 && workerList) {
        const noWorkers = workerList.length === 0;
        content = (
            <section className="flex flex-col items-center gap-3.5 rounded-panel border border-dashed border-line-3 px-6 py-16 text-center">
                <ProjectsDrawing />
                <h2 className="mt-2 text-h2">{t('projects.empty.heading')}</h2>
                <p className="max-w-110 text-muted-foreground">{t('projects.empty.text')}</p>
                {noWorkers ? (
                    <>
                        <p className="max-w-110 text-muted-foreground">
                            {t('projects.empty.noWorkers')}
                        </p>
                        <Button asChild size="lg" variant="secondary" className="font-medium">
                            <Link to={WorkspacePath.Workers}>
                                {t('projects.empty.workers')}
                                <span aria-hidden="true" className="arr">
                                    →
                                </span>
                            </Link>
                        </Button>
                    </>
                ) : (
                    <NewProjectButton
                        workspaceId={workspaceId}
                        disabledReasonId={disabledReasonId}
                    />
                )}
            </section>
        );
    } else if (list && workerList) {
        content = (
            <ul
                aria-label={t('projects.listLabel', { workspace: workspace.name })}
                className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-4"
            >
                {list.map((project) => (
                    <li key={project.id} className="flex">
                        <ProjectCard project={project} workers={workerList} />
                    </li>
                ))}
                {canEdit && (
                    <li className="grid">
                        <NewProjectButton
                            workspaceId={workspaceId}
                            look={NewProjectButtonLook.Card}
                        />
                    </li>
                )}
            </ul>
        );
    } else if (projects.isError || workers.isError) {
        content = (
            <LoadFailed
                onRetry={() => {
                    void projects.refetch();
                    void workers.refetch();
                }}
            />
        );
    } else {
        content = (
            <div
                aria-busy="true"
                className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-4"
            >
                <p className="sr-only">{tCommon('pending')}</p>
                <span aria-hidden="true" className="m-skel h-40 rounded-box" />
                <span aria-hidden="true" className="m-skel h-40 rounded-box" />
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex max-w-[44rem] min-w-0 flex-col gap-1">
                    <h1 className="text-h1 tracking-[-0.015em]">{t('projects.heading')}</h1>
                    <p className="text-muted-foreground">{t('projects.intro')}</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    {!canEdit && (
                        <p id={reasonId} className="max-w-60 text-small text-muted-foreground">
                            {t('readOnly')}
                        </p>
                    )}
                    <NewProjectButton
                        workspaceId={workspaceId}
                        disabledReasonId={disabledReasonId}
                    />
                </div>
            </div>
            {content}
        </div>
    );
}

/**
 * One project as a card: its tile, its name (the link, stretched over the card) and folder;
 * its worker and that worker's status, or "Needs a worker"; its key; its description.
 */
function ProjectCard({
    project,
    workers,
}: {
    readonly project: Project;
    readonly workers: readonly WorkerSummary[];
}) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const worker = workers.find(({ id }) => id === project.workerId);
    return (
        <article className="relative flex min-w-0 flex-1 flex-col gap-4 rounded-box border border-line bg-background p-5 transition-[border-color,box-shadow] duration-200 focus-within:shadow-focus hover:border-line-3">
            <div className="flex min-w-0 items-start gap-3.5">
                <ProjectTile project={project} />
                <div className="flex min-w-0 flex-col gap-0.5">
                    <h2 className="text-h3">
                        <Link
                            to={projectPagePath(project.id, ProjectSection.Tickets)}
                            className="text-foreground no-underline outline-none after:absolute after:inset-0 after:rounded-box after:content-['']"
                        >
                            {project.name}
                        </Link>
                    </h2>
                    <p
                        className="truncate font-mono text-mono-sm text-muted-foreground"
                        title={project.folder}
                    >
                        {project.folder}
                    </p>
                </div>
            </div>
            <dl className="flex flex-wrap items-center gap-x-4 gap-y-2 text-text-2">
                <div className="flex min-w-0 items-center gap-2">
                    <dt className="sr-only">{t('projects.worker')}</dt>
                    <dd className="flex min-w-0 items-center gap-2">
                        {worker ? (
                            <>
                                <WorkerDot status={worker.status} />
                                <span className="truncate">{worker.name}</span>
                                <span className="text-small text-muted-foreground">
                                    {t(`workerStatus.${worker.status}`)}
                                </span>
                            </>
                        ) : (
                            <Badge variant="warn" dot>
                                {t('needsWorker')}
                            </Badge>
                        )}
                    </dd>
                </div>
                <div className="flex items-center gap-2">
                    <dt className="sr-only">{t('project.key')}</dt>
                    <dd>
                        <span className="rounded-[5px] border border-line-2 px-1.5 py-px font-mono text-mono-sm text-text-2">
                            {project.key}
                        </span>
                    </dd>
                </div>
            </dl>
            <p
                className={`border-t border-line pt-3.5 text-small ${project.description ? 'text-text-2' : 'text-muted-foreground'}`}
            >
                {project.description || t('noDescription')}
            </p>
        </article>
    );
}
