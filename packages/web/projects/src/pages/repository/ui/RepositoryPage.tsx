import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { repositoryLabelOf, type Repository, type RepositoryUse } from '@landed/contracts';
import {
    Button,
    SettingsSection,
    SettingsSectionBody,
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
import { FolderGit2, Workflow } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { repositoryQueries } from '../../../entities/repository';
import { DeleteRepositoryButton, RepositoryForm } from '../../../features/edit-repository';
import { ProjectSection, projectPagePath } from '../../../shared/config/project-paths';
import { PROJECTS_NAMESPACE } from '../../../shared/i18n/projects-messages';
import { useCanEditProjects } from '../../../shared/lib/useCanEditProjects';

const NOT_FOUND = 404;

/** How often the workers' statuses are read again while the page is open. */
const WORKER_POLL_MS = 30_000;

export interface RepositoryPageProps {
    readonly workspaceId: string;
    readonly repositoryId: string;
}

/**
 * `/repositories/$repoId`: the repository's name and key, its settings (an Owner or an Admin
 * edits them, a Member reads them), what uses it with links there, and deleting it. Under the
 * breadcrumb "Repositories / <key>". A repository the workspace does not have says so with a
 * way back.
 */
export function RepositoryPage({ workspaceId, repositoryId }: RepositoryPageProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const navigate = useNavigate();
    const canEdit = useCanEditProjects();
    // Bumped by "Reload", so the form starts again from the repository as stored now.
    const [loadCount, setLoadCount] = useState(0);
    const repository = useQuery({
        ...repositoryQueries.detail(api, workspaceId, repositoryId),
        staleTime: Infinity,
    });
    const repositories = useQuery(repositoryQueries.list(api, workspaceId));
    const workers = useQuery({
        ...workerQueries.list(api, workspaceId),
        refetchInterval: WORKER_POLL_MS,
    });
    const key = repository.data?.key;
    useDocumentTitle(key ? t('repository.title', { key }) : t('repositoriesPage.title'));
    usePageBreadcrumb(
        key
            ? [
                  { label: tCommon('workspaceNav.repositories'), to: WorkspacePath.Repositories },
                  {
                      label: key,
                      to: `${WorkspacePath.Repositories}/${encodeURIComponent(repositoryId)}`,
                  },
              ]
            : undefined,
    );

    if (repository.data && workers.data) {
        const data = repository.data;
        const takenKeys = new Set(
            (repositories.data?.repositories ?? [])
                .filter(({ id }) => id !== data.id)
                .map(({ key: other }) => other),
        );
        return (
            <div className="flex max-w-[48rem] flex-col gap-6">
                <RepositoryHeader repository={data} />
                {!canEdit && (
                    <p className="text-muted-foreground">{t('repositoriesPage.readOnly')}</p>
                )}
                <RepositoryForm
                    key={`${data.id}:${loadCount}`}
                    workspaceId={workspaceId}
                    repository={data}
                    workers={workers.data.workers}
                    takenKeys={takenKeys}
                    canEdit={canEdit}
                    onReload={() => {
                        void repository.refetch().then(() => setLoadCount((count) => count + 1));
                    }}
                />
                <UsedBy uses={data.usedBy} />
                {canEdit && (
                    <SettingsSection
                        title={t('repository.danger')}
                        description={t('repository.dangerText')}
                        tone="danger"
                    >
                        <SettingsSectionFooter>
                            <DeleteRepositoryButton
                                workspaceId={workspaceId}
                                repository={data}
                                onDeleted={() => void navigate({ to: WorkspacePath.Repositories })}
                            />
                        </SettingsSectionFooter>
                    </SettingsSection>
                )}
            </div>
        );
    }
    if (repository.error instanceof ApiError && repository.error.status === NOT_FOUND) {
        return (
            <div className="flex flex-col items-start gap-3">
                <h1 className="text-h1">{tCommon('notFound.heading')}</h1>
                <p className="text-muted-foreground">{t('repository.notFound')}</p>
                <Button asChild variant="secondary">
                    <Link to={WorkspacePath.Repositories}>{t('repository.back')}</Link>
                </Button>
            </div>
        );
    }
    if (repository.isError || workers.isError) {
        return (
            <LoadFailed
                onRetry={() => {
                    void repository.refetch();
                    void workers.refetch();
                }}
            />
        );
    }
    return (
        <div aria-busy="true" className="flex flex-col gap-4">
            <p className="sr-only">{tCommon('pending')}</p>
            <span aria-hidden="true" className="m-skel h-14 w-80 rounded-box" />
            <span aria-hidden="true" className="m-skel h-48 w-full rounded-box" />
        </div>
    );
}

/** The repository's icon, its name as the `h1` and its key under it. */
function RepositoryHeader({ repository }: { readonly repository: Repository }) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    return (
        <div className="flex min-w-0 items-start gap-4">
            <span
                aria-hidden="true"
                className="flex size-12 shrink-0 items-center justify-center rounded-[12px] border border-line-2 bg-surface text-text-2"
            >
                <FolderGit2 className="size-5" strokeWidth={2} />
            </span>
            <div className="flex min-w-0 flex-col gap-1">
                <h1 className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]">
                    {repositoryLabelOf(repository)}
                </h1>
                <p className="text-small text-muted-foreground">
                    {t('repositories.keyUsedAs')}{' '}
                    <code className="font-mono text-mono-sm text-text-2">{repository.key}</code>
                </p>
            </div>
        </div>
    );
}

/** Where a use of the repository is edited: the project's settings, its pipeline, the flow. */
function pathOf(use: RepositoryUse): string {
    if (use.kind === 'flow') return `/flows/${encodeURIComponent(use.ownerId)}`;
    return projectPagePath(
        use.ownerId,
        use.kind === 'project' ? ProjectSection.Settings : ProjectSection.Pipeline,
    );
}

/** What uses the repository: projects that start their tickets with it, and steps that name it. */
function UsedBy({ uses }: { readonly uses: readonly RepositoryUse[] }) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    return (
        <SettingsSection
            title={t('repositoriesPage.usedBy')}
            description={t('repository.usedByText')}
        >
            <SettingsSectionBody>
                {uses.length === 0 ? (
                    <p className="text-muted-foreground">{t('repositoriesPage.unused')}</p>
                ) : (
                    <ul className="flex flex-col gap-1.5">
                        {uses.map((use) => (
                            <li
                                key={`${use.kind}-${use.ownerId}-${use.nodeId ?? ''}`}
                                className="flex flex-wrap items-center gap-x-2 text-text-2"
                            >
                                {use.kind !== 'project' && (
                                    <Workflow
                                        aria-hidden="true"
                                        className="size-3.5 text-muted-foreground"
                                    />
                                )}
                                <span className="text-small text-muted-foreground">
                                    {t(`repository.useKind.${use.kind}`)}
                                </span>
                                <Link to={pathOf(use)}>
                                    {use.nodeTitle === null
                                        ? use.ownerName
                                        : `${use.ownerName} · ${use.nodeTitle}`}
                                </Link>
                            </li>
                        ))}
                    </ul>
                )}
            </SettingsSectionBody>
        </SettingsSection>
    );
}
