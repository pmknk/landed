import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { Project, WorkerSummary } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Badge,
    Button,
    SettingsSection,
    SettingsSectionFooter,
} from '@landed/design-system';
import {
    ApiError,
    COMMON_NAMESPACE,
    LoadFailed,
    WorkspacePath,
    useApiClient,
    useDocumentTitle,
    usePageBreadcrumb,
} from '@landed/web-shell';
import { workerQueries } from '@landed/web-workers';
import { GitBranch, Plus, Ticket, Workflow } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ProjectTile, projectQueries } from '../../../entities/project';
import { DeleteProjectButton } from '../../../features/delete-project';
import { ProjectSettingsForm } from '../../../features/edit-project';
import { ProjectSection, projectPagePath } from '../../../shared/config/project-paths';
import { PROJECTS_NAMESPACE } from '../../../shared/i18n/projects-messages';
import { useCanEditProjects } from '../../../shared/lib/useCanEditProjects';
import { WorkerDot } from '../../../shared/ui/WorkerDot';

const NOT_FOUND = 404;

/** How often the worker's status is read again while the page is open. */
const WORKER_POLL_MS = 30_000;

/** The project's pages, in the order of their links. */
const SECTIONS: readonly ProjectSection[] = [
    ProjectSection.Tickets,
    ProjectSection.Pipeline,
    ProjectSection.Settings,
];

export interface ProjectPageProps {
    readonly workspaceId: string;
    readonly projectId: string;
    /** Which of the project's pages is shown. */
    readonly section: ProjectSection;
}

/**
 * `/projects/$projectId` and its `/pipeline` and `/settings`: the project's header — its tile,
 * the `h1` with its name and key, its folder, its worker with that worker's status (or "Needs
 * a worker") and its main branch — then links to its pages, and the shown one: Tickets and
 * Pipeline are empty until pipelines exist; Settings edits the project and deletes it (an
 * Owner or an Admin). Under the breadcrumb "Projects / <name>". A project the workspace does
 * not have says so with a way back.
 */
export function ProjectPage({ workspaceId, projectId, section }: ProjectPageProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    // Bumped by "Reload", so the settings start again from the project as stored now.
    const [loadCount, setLoadCount] = useState(0);
    const project = useQuery({
        ...projectQueries.detail(api, workspaceId, projectId),
        staleTime: Infinity,
    });
    const workers = useQuery({
        ...workerQueries.list(api, workspaceId),
        refetchInterval: WORKER_POLL_MS,
    });
    const name = project.data?.name;
    const sectionLabel = t(`nav.${section}`);
    useDocumentTitle(
        name
            ? section === ProjectSection.Tickets
                ? t('project.title', { name })
                : t('project.sectionTitle', { section: sectionLabel, name })
            : t('projects.title'),
    );
    usePageBreadcrumb(
        name
            ? [
                  { label: tCommon('workspaceNav.projects'), to: WorkspacePath.Projects },
                  { label: name, to: projectPagePath(projectId, ProjectSection.Tickets) },
              ]
            : undefined,
    );

    if (project.data && workers.data) {
        return (
            <div className="flex flex-col gap-6">
                <ProjectHeader project={project.data} workers={workers.data.workers} />
                <SectionLinks projectId={projectId} />
                {section === ProjectSection.Tickets && <TicketsSection />}
                {section === ProjectSection.Pipeline && (
                    <PipelineSection name={project.data.name} />
                )}
                {section === ProjectSection.Settings && (
                    <SettingsSectionView
                        key={`${project.data.id}:${loadCount}`}
                        workspaceId={workspaceId}
                        project={project.data}
                        workers={workers.data.workers}
                        onReload={() => {
                            void project.refetch().then(() => setLoadCount((count) => count + 1));
                        }}
                    />
                )}
            </div>
        );
    }
    if (project.error instanceof ApiError && project.error.status === NOT_FOUND) {
        return (
            <div className="flex flex-col items-start gap-3">
                <h1 className="text-h1">{tCommon('notFound.heading')}</h1>
                <p className="text-muted-foreground">{t('project.notFound')}</p>
                <Button asChild variant="secondary">
                    <Link to={WorkspacePath.Projects}>{t('project.backToProjects')}</Link>
                </Button>
            </div>
        );
    }
    if (project.isError || workers.isError) {
        return (
            <LoadFailed
                onRetry={() => {
                    void project.refetch();
                    void workers.refetch();
                }}
            />
        );
    }
    return (
        <div aria-busy="true" className="flex flex-col gap-4">
            <p className="sr-only">{tCommon('pending')}</p>
            <span aria-hidden="true" className="m-skel h-14 w-80 rounded-box" />
            <span aria-hidden="true" className="m-skel h-10 w-64 rounded-box" />
            <span aria-hidden="true" className="m-skel h-48 w-full rounded-box" />
        </div>
    );
}

/** The tile, the name and key, and a line with the folder, the worker and the main branch. */
function ProjectHeader({
    project,
    workers,
}: {
    readonly project: Project;
    readonly workers: readonly WorkerSummary[];
}) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const worker = workers.find(({ id }) => id === project.workerId);
    return (
        <div className="flex flex-col gap-4">
            <div className="flex min-w-0 items-start gap-4">
                <ProjectTile project={project} size="lg" />
                <div className="flex min-w-0 flex-col gap-1.5">
                    <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]">
                        {project.name}
                        <span className="rounded-[6px] border border-line-2 px-2 py-0.5 font-mono text-mono text-text-2">
                            <span className="sr-only">{t('project.key')} </span>
                            {project.key}
                        </span>
                    </h1>
                    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-text-2">
                        <span className="font-mono text-mono-sm text-muted-foreground [overflow-wrap:anywhere]">
                            {project.folder}
                        </span>
                        {worker ? (
                            <span className="flex items-center gap-2">
                                <WorkerDot status={worker.status} />
                                {worker.name}
                                <span className="text-small text-muted-foreground">
                                    {t(`workerStatus.${worker.status}`)}
                                </span>
                            </span>
                        ) : (
                            <Badge variant="warn" dot>
                                {t('needsWorker')}
                            </Badge>
                        )}
                        <span className="flex items-center gap-1.5">
                            <GitBranch
                                aria-hidden="true"
                                className="size-3.5 text-muted-foreground"
                            />
                            <span className="font-mono text-mono-sm">{project.mainBranch}</span>
                        </span>
                    </p>
                    {project.description && (
                        <p className="max-w-[44rem] text-muted-foreground">{project.description}</p>
                    )}
                </div>
            </div>
            {!worker && (
                <Alert variant="warn">
                    <AlertDescription className="flex flex-wrap items-center gap-3">
                        <span className="min-w-0 flex-1">{t('project.needsWorker')}</span>
                        <Button asChild variant="secondary" size="sm">
                            <Link to={projectPagePath(project.id, ProjectSection.Settings)}>
                                {t('project.openSettings')}
                            </Link>
                        </Button>
                    </AlertDescription>
                </Alert>
            )}
        </div>
    );
}

/**
 * Links to the project's pages, drawn as tabs; the router marks the shown one
 * `aria-current="page"`.
 */
function SectionLinks({ projectId }: { readonly projectId: string }) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    return (
        <nav aria-label={t('project.sections')}>
            <ul className="flex min-w-0 gap-1 overflow-x-auto shadow-[inset_0_-1px_0_var(--line)] [scrollbar-width:none]">
                {SECTIONS.map((section) => (
                    <li key={section}>
                        <SectionLink to={projectPagePath(projectId, section)}>
                            {t(`nav.${section}`)}
                        </SectionLink>
                    </li>
                ))}
            </ul>
        </nav>
    );
}

function SectionLink({ to, children }: { readonly to: string; readonly children: string }) {
    return (
        <Link
            to={to}
            activeOptions={{ exact: true }}
            className="inline-flex shrink-0 items-center border-b-2 border-transparent px-2.5 pt-1 pb-2 text-label whitespace-nowrap text-muted-foreground no-underline transition-colors duration-200 hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground forced-colors:aria-[current=page]:border-[Highlight]"
        >
            {children}
        </Link>
    );
}

/** Tickets, empty until pipelines exist: "New ticket" disabled with why. */
function TicketsSection() {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const reasonId = useId();
    return (
        <section aria-labelledby={`${reasonId}-heading`} className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id={`${reasonId}-heading`} className="text-h2">
                    {t('project.tickets.heading')}
                </h2>
                <div className="flex items-center gap-3">
                    <p id={reasonId} className="text-small text-muted-foreground">
                        {t('project.tickets.newUnavailable')}
                    </p>
                    <Button type="button" disabled aria-describedby={reasonId}>
                        <Plus aria-hidden="true" strokeWidth={2.2} className="size-3.5!" />
                        {t('project.tickets.new')}
                    </Button>
                </div>
            </div>
            <EmptyState
                icon={<Ticket className="size-5" strokeWidth={1.8} />}
                heading={t('project.tickets.empty')}
                text={t('project.tickets.emptyText')}
            />
        </section>
    );
}

/** Pipeline, empty until the pipeline editor exists. */
function PipelineSection({ name }: { readonly name: string }) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const headingId = useId();
    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
                <h2 id={headingId} className="text-h2">
                    {t('project.pipeline.heading')}
                </h2>
                <p className="text-muted-foreground">{t('project.pipeline.intro', { name })}</p>
            </div>
            <EmptyState
                icon={<Workflow className="size-5" strokeWidth={1.8} />}
                heading={t('project.pipeline.empty')}
                text={t('project.pipeline.emptyText')}
            />
        </section>
    );
}

function EmptyState({
    icon,
    heading,
    text,
}: {
    readonly icon: ReactNode;
    readonly heading: string;
    readonly text: string;
}) {
    return (
        <div className="flex flex-col items-center gap-3 rounded-panel border border-dashed border-line-3 px-6 py-14 text-center">
            <span
                aria-hidden="true"
                className="flex size-11 items-center justify-center rounded-[10px] border border-dashed border-line-3 bg-surface text-muted-foreground"
            >
                {icon}
            </span>
            <p className="text-h3">{heading}</p>
            <p className="max-w-110 text-muted-foreground">{text}</p>
        </div>
    );
}

/** Settings: the project's settings form, then deleting it (an Owner or an Admin). */
function SettingsSectionView({
    workspaceId,
    project,
    workers,
    onReload,
}: {
    readonly workspaceId: string;
    readonly project: Project;
    readonly workers: readonly WorkerSummary[];
    readonly onReload: () => void;
}) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const navigate = useNavigate();
    const canEdit = useCanEditProjects();
    return (
        <div className="flex max-w-[48rem] flex-col gap-5">
            <div className="flex flex-col gap-1">
                <h2 className="text-h2">{t('settings.heading')}</h2>
                <p className="text-muted-foreground">
                    {canEdit ? t('settings.intro', { name: project.name }) : t('readOnly')}
                </p>
            </div>
            <ProjectSettingsForm
                workspaceId={workspaceId}
                project={project}
                workers={workers}
                canEdit={canEdit}
                onReload={onReload}
            />
            {canEdit && (
                <SettingsSection
                    title={t('settings.danger')}
                    description={t('settings.dangerText')}
                    tone="danger"
                >
                    <SettingsSectionFooter>
                        <DeleteProjectButton
                            workspaceId={workspaceId}
                            project={project}
                            onDeleted={() => void navigate({ to: WorkspacePath.Projects })}
                        />
                    </SettingsSectionFooter>
                </SettingsSection>
            )}
        </div>
    );
}
