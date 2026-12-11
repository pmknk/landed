import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { Repository, WorkerSummary } from '@landed/contracts';
import {
    Button,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@landed/design-system';
import {
    COMMON_NAMESPACE,
    LoadFailed,
    useApiClient,
    useDocumentTitle,
    useFocusAfterRender,
    WorkspacePath,
} from '@landed/web-shell';
import { GitBranch, KeyRound, Monitor, MoreHorizontal, Plus, ShieldCheck } from 'lucide-react';
import { useId, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import {
    isOnline,
    relativeTime,
    shownVersion,
    useNow,
    workerQueries,
    workerRepositoriesQuery,
    WorkerStatusBadge,
} from '../../../entities/worker';
import { AddWorkerDialog } from '../../../features/add-worker';
import { DeleteWorkerDialog } from '../../../features/delete-worker';
import { GlobalSkillsToggle } from '../../../features/global-skills';
import { ReplaceWorkerTokenDialogs } from '../../../features/replace-worker-token';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';

/** How often the page reads the workers again, and moves "last seen" on. */
const REFRESH_INTERVAL_MS = 10_000;

/** The dot on each worker's machine icon: online green and pulsing, waiting amber, offline faint. */
const STATUS_DOT: Record<WorkerSummary['status'], string> = {
    online: 'bg-ok m-pulse',
    waiting: 'bg-warn',
    offline: 'bg-faint',
};

/** A `--d` stagger step for the motion classes. */
const stagger = (d: number) => ({ '--d': d }) as CSSProperties;

export interface WorkersPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
}

/**
 * `/workers`: the workspace's workers, in the workspace frame's panel. The `h1` "Workers" with
 * how many are online and "Add worker", which opens the add-worker dialog; then the workers,
 * newest first, each a card with its status on its machine icon and as a badge, where it runs
 * (hostname, os and version), when it was last seen and a menu with "Replace token" and
 * "Delete worker"; or, without any, an empty state with "Add worker". Beside them, what a
 * worker is and how to set one up. Read every 10 s. Titled "Workers – Landed".
 */
export function WorkersPage({ workspaceId }: WorkersPageProps) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    useDocumentTitle(t('title'));
    const listHeadingId = useId();
    const [adding, setAdding] = useState(false);
    const api = useApiClient();
    const list = useQuery({
        ...workerQueries.list(api, workspaceId),
        refetchInterval: REFRESH_INTERVAL_MS,
    });
    const repositories = useQuery(workerRepositoriesQuery(api, workspaceId)).data?.repositories;
    const workers = list.data?.workers;
    const online = workers?.filter(isOnline).length ?? 0;

    let content;
    if (workers) {
        content =
            workers.length > 0 ? (
                <ul aria-labelledby={listHeadingId} className="flex flex-col gap-3">
                    {workers.map((worker, index) => (
                        <li key={worker.id} className="m-rise" style={stagger(index)}>
                            <WorkerCard
                                workspaceId={workspaceId}
                                worker={worker}
                                repositories={repositories ?? []}
                            />
                        </li>
                    ))}
                </ul>
            ) : (
                <NoWorkers onAdd={() => setAdding(true)} />
            );
    } else if (list.isError) {
        content = <LoadFailed onRetry={() => void list.refetch()} />;
    } else {
        content = (
            <div aria-busy="true" className="flex flex-col gap-3">
                <p className="sr-only">{tCommon('pending')}</p>
                <span aria-hidden="true" className="m-skel h-[4.5rem] w-full rounded-box" />
                <span aria-hidden="true" className="m-skel h-[4.5rem] w-full rounded-box" />
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="flex min-w-0 flex-col gap-1">
                    <h1 className="text-h1 tracking-[-0.015em]">{t('heading')}</h1>
                    <p className="text-muted-foreground">
                        {workers && workers.length > 0
                            ? t('subline', { online, count: workers.length })
                            : t('sublineShort')}
                    </p>
                </div>
                <Button type="button" className="font-medium" onClick={() => setAdding(true)}>
                    <Plus aria-hidden="true" strokeWidth={2.2} className="size-3.5!" />
                    {t('addButton')}
                </Button>
            </div>
            <div className="flex flex-wrap items-start gap-x-6 gap-y-6">
                <section
                    aria-labelledby={listHeadingId}
                    className="flex min-w-0 flex-[2_1_35rem] flex-col gap-3"
                >
                    <div className="flex items-baseline justify-between gap-3">
                        <h2 id={listHeadingId} className="text-h2">
                            {t('listLabel')}
                        </h2>
                        {workers && workers.length > 0 && (
                            <span className="text-small text-muted-foreground">
                                {t('count', { count: workers.length })}
                            </span>
                        )}
                    </div>
                    {content}
                </section>
                <AboutWorkers />
            </div>
            <AddWorkerDialog workspaceId={workspaceId} open={adding} onOpenChange={setAdding} />
        </div>
    );
}

/** No worker yet: a drawn machine waiting for its plug, what a worker is, and "Add worker". */
function NoWorkers({ onAdd }: { readonly onAdd: () => void }) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    return (
        <div className="flex flex-col items-center gap-3.5 rounded-panel border border-dashed border-line-3 px-6 py-14 text-center">
            <div aria-hidden="true" className="relative h-20 w-28">
                <div className="absolute inset-x-0 top-0 h-15 rounded-box border border-line-2 bg-surface" />
                <div className="absolute inset-x-3 top-3 h-1.5 rounded-[3px] bg-line-2" />
                <div className="absolute top-6.5 left-3 h-1.5 w-12 rounded-[3px] bg-line-2" />
                <div className="absolute bottom-1 left-1/2 h-1.5 w-14 -translate-x-1/2 rounded-full bg-line-2" />
                <div className="absolute -right-2.5 -bottom-1 flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Plus className="size-4" strokeWidth={2.4} />
                </div>
            </div>
            <p className="mt-2 text-h2">{t('empty.heading')}</p>
            <p className="max-w-110 text-muted-foreground">{t('empty.text')}</p>
            <Button type="button" size="lg" className="font-medium" onClick={onAdd}>
                {t('addButton')}
                <span aria-hidden="true" className="arr">
                    →
                </span>
            </Button>
        </div>
    );
}

interface WorkerCardProps {
    readonly workspaceId: string;
    readonly worker: WorkerSummary;
    /** The workspace's repositories, to show the ones cloned on this worker. */
    readonly repositories: readonly Repository[];
}

/**
 * One worker: its machine icon with a status dot, its name and where it runs, its status, when
 * it was last seen, and its "⋯" menu (Replace token, Delete worker); below, the repositories
 * cloned on it (with their folders) and the names of the secrets it has.
 */
function WorkerCard({ workspaceId, worker, repositories }: WorkerCardProps) {
    const { t, i18n } = useTranslation(WORKERS_NAMESPACE);
    const now = useNow(REFRESH_INTERVAL_MS);
    const focusAfterRender = useFocusAfterRender();
    const menuRef = useRef<HTMLButtonElement>(null);
    const [replacing, setReplacing] = useState(false);
    const [deleting, setDeleting] = useState(false);

    const seen = isOnline(worker)
        ? t('seen.online')
        : worker.lastSeenAt
          ? t('seen.last', { time: relativeTime(worker.lastSeenAt, now, i18n.language) })
          : t('seen.never');

    return (
        <article
            aria-label={worker.name}
            className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-box border border-line bg-surface px-4 py-3.5"
        >
            <span className="relative inline-flex size-9 flex-none items-center justify-center rounded-[10px] bg-muted-bg text-text-2">
                <Monitor aria-hidden="true" className="size-[1.125rem]" strokeWidth={1.8} />
                <span
                    aria-hidden="true"
                    className={`absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full shadow-[0_0_0_2px_var(--surface)] ${STATUS_DOT[worker.status]}`}
                    style={{ '--pc': 'var(--ok-line)' } as CSSProperties}
                />
            </span>
            <div className="flex min-w-0 flex-[1_1_14rem] flex-col">
                <h3 className="text-[0.875rem] leading-5 font-semibold [overflow-wrap:anywhere]">
                    {worker.name}
                </h3>
                <span className="font-mono text-[0.6875rem] leading-4 font-medium text-muted-foreground [overflow-wrap:anywhere]">
                    {worker.host
                        ? t('meta', {
                              hostname: worker.host.hostname,
                              os: worker.host.os,
                              version: shownVersion(worker.host.version),
                          })
                        : t('metaUnknown')}
                </span>
            </div>
            <WorkerStatusBadge status={worker.status} />
            <span className="min-w-[8.5rem] text-small text-muted-foreground">{seen}</span>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        ref={menuRef}
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t('menu.label', { name: worker.name })}
                        className="size-8 p-0 text-muted-foreground"
                    >
                        <MoreHorizontal aria-hidden="true" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-48">
                    <DropdownMenuItem onSelect={() => setReplacing(true)}>
                        {t('menu.replaceToken')}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-err-text" onSelect={() => setDeleting(true)}>
                        {t('menu.delete')}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <WorkerAbilities worker={worker} repositories={repositories} />
            <GlobalSkillsToggle workspaceId={workspaceId} worker={worker} />
            <ReplaceWorkerTokenDialogs
                workspaceId={workspaceId}
                worker={worker}
                confirming={replacing}
                onConfirmingChange={setReplacing}
                onFinished={() => focusAfterRender(() => menuRef.current)}
            />
            <DeleteWorkerDialog
                workspaceId={workspaceId}
                worker={worker}
                open={deleting}
                onOpenChange={setDeleting}
                onDeleted={() =>
                    focusAfterRender(() => document.querySelector<HTMLElement>('main h1'))
                }
            />
        </article>
    );
}

/**
 * What a worker can take: the repositories with a folder on it, each linking to its page with
 * the folder, and the names of its secrets (never their values) and whether `gh` is signed in.
 */
function WorkerAbilities({ worker, repositories }: Omit<WorkerCardProps, 'workspaceId'>) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const located = repositories.flatMap((repository) =>
        repository.locations
            .filter(({ workerId }) => workerId === worker.id)
            .map(({ folder }) => ({ repository, folder })),
    );
    return (
        <dl className="grid basis-full grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1.5 border-t border-line pt-2.5 text-small">
            <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
                <GitBranch aria-hidden="true" className="size-3.5" />
                {t('abilities.repositories')}
            </dt>
            <dd className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
                {located.length === 0 ? (
                    <span className="text-muted-foreground">{t('abilities.noRepositories')}</span>
                ) : (
                    located.map(({ repository, folder }) => (
                        <span
                            key={repository.id}
                            className="inline-flex min-w-0 items-baseline gap-1.5"
                        >
                            <Link
                                to={`${WorkspacePath.Repositories}/$repoId`}
                                params={{ repoId: repository.id }}
                                className="font-mono text-mono-sm font-semibold text-link"
                            >
                                {repository.key}
                            </Link>
                            <span
                                className="truncate font-mono text-[0.6875rem] text-muted-foreground"
                                title={folder}
                            >
                                {folder}
                            </span>
                        </span>
                    ))
                )}
            </dd>
            <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
                <KeyRound aria-hidden="true" className="size-3.5" />
                {t('abilities.secrets')}
            </dt>
            <dd className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                {worker.secretNames.length === 0 ? (
                    <span className="text-muted-foreground">{t('abilities.noSecrets')}</span>
                ) : (
                    worker.secretNames.map((name) => (
                        <code
                            key={name}
                            className="rounded-[5px] bg-code-bg px-1.5 font-mono text-[0.6875rem] text-code-text"
                        >
                            {name}
                        </code>
                    ))
                )}
                <span className="text-muted-foreground">
                    {worker.githubCli ? t('abilities.githubCli') : t('abilities.noGithubCli')}
                </span>
            </dd>
        </dl>
    );
}

/** The aside: that the code stays on the team's machines, and how a worker is set up. */
function AboutWorkers() {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const headingId = useId();
    return (
        <aside
            aria-label={t('about.label')}
            className="m-rise flex min-w-0 flex-[1_1_17.5rem] flex-col gap-4"
            style={stagger(2)}
        >
            <div className="flex gap-2.5 rounded-box border border-ok-line bg-ok-bg px-3.5 py-3">
                <ShieldCheck
                    aria-hidden="true"
                    className="mt-0.5 size-4 flex-none text-ok"
                    strokeWidth={2}
                />
                <div>
                    <div className="font-semibold">{t('about.privacyTitle')}</div>
                    <div className="text-ok-text">{t('about.privacyText')}</div>
                </div>
            </div>
            <section aria-labelledby={headingId} className="flex flex-col gap-2.5">
                <h2 id={headingId} className="text-h2">
                    {t('about.heading')}
                </h2>
                <ol className="flex flex-col gap-2.5">
                    {(['step1', 'step2', 'step3'] as const).map((step, index) => (
                        <li key={step} className="flex gap-2.5 text-text-2">
                            <span
                                aria-hidden="true"
                                className="mt-px inline-flex size-5 flex-none items-center justify-center rounded-full bg-muted-bg font-mono text-[0.6875rem] font-bold text-text-2"
                            >
                                {index + 1}
                            </span>
                            <span>{t(`about.${step}`)}</span>
                        </li>
                    ))}
                </ol>
            </section>
        </aside>
    );
}
