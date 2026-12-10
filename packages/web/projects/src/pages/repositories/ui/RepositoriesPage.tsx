import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
    repositoryLabelOf,
    type Repository,
    type RepositoryUse,
    type WorkerSummary,
} from '@landed/contracts';
import {
    Button,
    Table,
    TableBody,
    TableCaption,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    TableRowLink,
} from '@landed/design-system';
import { useShownWorkspace } from '@landed/web-onboarding';
import { COMMON_NAMESPACE, LoadFailed, useApiClient, useDocumentTitle } from '@landed/web-shell';
import { workerQueries } from '@landed/web-workers';
import { FolderGit2, GitBranch, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NewRepositoryDialog, repositoryQueries } from '../../../entities/repository';
import { PROJECTS_NAMESPACE } from '../../../shared/i18n/projects-messages';
import { useCanEditProjects } from '../../../shared/lib/useCanEditProjects';
import { WorkerDot } from '../../../shared/ui/WorkerDot';

/** How often the workers' statuses are read again while the page is open. */
const WORKER_POLL_MS = 30_000;

export interface RepositoriesPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
}

/**
 * `/repositories`: the `h1` "Repositories", what a repository is and "New repository" (for an
 * Owner or an Admin), then a table of the workspace's repositories — the key (the link to its
 * page) and name, the main branch, the workers it is cloned on (each with its status) and what
 * uses it (projects, and steps of pipelines and flows). Titled "Repositories – Landed".
 */
export function RepositoriesPage({ workspaceId }: RepositoriesPageProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    useDocumentTitle(t('repositoriesPage.title'));
    const api = useApiClient();
    const navigate = useNavigate();
    const workspace = useShownWorkspace();
    const canEdit = useCanEditProjects();
    const reasonId = useId();
    const [creating, setCreating] = useState(false);
    const repositories = useQuery(repositoryQueries.list(api, workspaceId));
    const workers = useQuery({
        ...workerQueries.list(api, workspaceId),
        refetchInterval: WORKER_POLL_MS,
    });
    const list = repositories.data?.repositories;

    let content;
    if (list && list.length === 0) {
        content = (
            <section className="flex flex-col items-center gap-3 rounded-panel border border-dashed border-line-3 px-6 py-14 text-center">
                <span
                    aria-hidden="true"
                    className="flex size-10 items-center justify-center rounded-[10px] border border-dashed border-line-3 text-muted-foreground"
                >
                    <FolderGit2 className="size-4.5" strokeWidth={2} />
                </span>
                <h2 className="text-h2">{t('repositoriesPage.empty')}</h2>
                <p className="max-w-110 text-muted-foreground">{t('repositoriesPage.emptyText')}</p>
            </section>
        );
    } else if (list) {
        content = (
            <Table>
                <TableCaption hidden>
                    {t('repositoriesPage.caption', { workspace: workspace.name })}
                </TableCaption>
                <TableHeader>
                    <TableRow>
                        <TableHead className="w-[28%]">
                            {t('repositoriesPage.repository')}
                        </TableHead>
                        <TableHead>{t('repositories.mainBranch')}</TableHead>
                        <TableHead>{t('repositoriesPage.workers')}</TableHead>
                        <TableHead>{t('repositoriesPage.usedBy')}</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {list.map((repository) => (
                        <RepositoryRow
                            key={repository.id}
                            repository={repository}
                            workers={workers.data?.workers ?? []}
                        />
                    ))}
                </TableBody>
            </Table>
        );
    } else if (repositories.isError) {
        content = <LoadFailed onRetry={() => void repositories.refetch()} />;
    } else {
        content = (
            <div aria-busy="true" className="flex flex-col gap-2">
                <p className="sr-only">{tCommon('pending')}</p>
                <span aria-hidden="true" className="m-skel h-14 w-full rounded-box" />
                <span aria-hidden="true" className="m-skel h-14 w-full rounded-box" />
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex max-w-[44rem] min-w-0 flex-col gap-1">
                    <h1 className="text-h1 tracking-[-0.015em]">{t('repositoriesPage.heading')}</h1>
                    <p className="text-muted-foreground">{t('repositoriesPage.intro')}</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    {!canEdit && (
                        <p id={reasonId} className="max-w-60 text-small text-muted-foreground">
                            {t('repositoriesPage.readOnly')}
                        </p>
                    )}
                    <Button
                        type="button"
                        disabled={!canEdit}
                        aria-describedby={canEdit ? undefined : reasonId}
                        onClick={() => setCreating(true)}
                    >
                        <Plus aria-hidden="true" strokeWidth={2.2} className="size-3.5!" />
                        {t('repositories.new')}
                    </Button>
                </div>
            </div>
            {content}
            {canEdit && (
                <NewRepositoryDialog
                    workspaceId={workspaceId}
                    open={creating}
                    onOpenChange={setCreating}
                    onCreated={(repository) =>
                        void navigate({
                            to: '/repositories/$repoId',
                            params: { repoId: repository.id },
                        })
                    }
                />
            )}
        </div>
    );
}

/** What uses a repository, in a few words: "Hortus · Thrive (Build, Test)". */
function usedByText(uses: readonly RepositoryUse[]): string[] {
    const byOwner = new Map<string, { name: string; nodes: string[] }>();
    for (const use of uses) {
        const entry = byOwner.get(use.ownerId) ?? { name: use.ownerName, nodes: [] };
        if (use.nodeTitle !== null) entry.nodes.push(use.nodeTitle);
        byOwner.set(use.ownerId, entry);
    }
    return [...byOwner.values()].map(({ name, nodes }) =>
        nodes.length === 0 ? name : `${name} (${[...new Set(nodes)].join(', ')})`,
    );
}

/** One repository: its key (the row's link) and name, branch, workers and uses. */
function RepositoryRow({
    repository,
    workers,
}: {
    readonly repository: Repository;
    readonly workers: readonly WorkerSummary[];
}) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const label = repositoryLabelOf(repository);
    const uses = usedByText(repository.usedBy);
    return (
        <TableRow>
            <TableCell>
                <span className="flex min-w-0 flex-col">
                    <TableRowLink asChild>
                        <Link
                            to="/repositories/$repoId"
                            params={{ repoId: repository.id }}
                            className="font-mono text-mono"
                        >
                            {repository.key}
                        </Link>
                    </TableRowLink>
                    {label !== repository.key && (
                        <span className="truncate text-small text-muted-foreground">{label}</span>
                    )}
                </span>
            </TableCell>
            <TableCell label={t('repositories.mainBranch')}>
                <span className="inline-flex items-center gap-1 font-mono text-mono-sm text-text-2">
                    <GitBranch aria-hidden="true" className="size-3" />
                    {repository.mainBranch}
                </span>
            </TableCell>
            <TableCell label={t('repositoriesPage.workers')}>
                {repository.locations.length === 0 ? (
                    <span className="text-muted-foreground">{t('repositoriesPage.noWorkers')}</span>
                ) : (
                    <ul className="flex flex-wrap gap-x-3 gap-y-1">
                        {repository.locations.map(({ workerId, folder }) => {
                            const worker = workers.find(({ id }) => id === workerId);
                            return (
                                <li
                                    key={workerId}
                                    title={folder}
                                    className="flex items-center gap-1.5"
                                >
                                    {worker !== undefined && <WorkerDot status={worker.status} />}
                                    <span>{worker?.name ?? t('repository.deletedWorker')}</span>
                                    {worker !== undefined && (
                                        <span className="sr-only">
                                            ({t(`workerStatus.${worker.status}`)})
                                        </span>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </TableCell>
            <TableCell label={t('repositoriesPage.usedBy')}>
                {uses.length === 0 ? (
                    <span className="text-muted-foreground">{t('repositoriesPage.unused')}</span>
                ) : (
                    <span className="line-clamp-2 text-text-2">{uses.join(' · ')}</span>
                )}
            </TableCell>
        </TableRow>
    );
}
