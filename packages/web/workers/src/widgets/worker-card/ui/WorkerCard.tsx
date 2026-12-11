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
import { useFocusAfterRender, WorkspacePath } from '@landed/web-shell';
import { GitBranch, KeyRound, Monitor, MoreHorizontal } from 'lucide-react';
import { useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import {
    isOnline,
    relativeTime,
    shownVersion,
    useNow,
    WorkerStatusBadge,
} from '../../../entities/worker';
import { DeleteWorkerDialog } from '../../../features/delete-worker';
import { GlobalSkillsToggle } from '../../../features/global-skills';
import { ReplaceWorkerTokenDialogs } from '../../../features/replace-worker-token';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';

/** How often "last seen" moves on. */
const REFRESH_INTERVAL_MS = 10_000;

/** The dot on each worker's machine icon: online green and pulsing, waiting amber, offline faint. */
const STATUS_DOT: Record<WorkerSummary['status'], string> = {
    online: 'bg-ok m-pulse',
    waiting: 'bg-warn',
    offline: 'bg-faint',
};

export interface WorkerCardProps {
    readonly workspaceId: string;
    readonly worker: WorkerSummary;
    /** The workspace's repositories, to show the ones cloned on this worker. */
    readonly repositories: readonly Repository[];
    /** Whether its name links to the worker's page (on the Workers list). */
    readonly linkToPage?: boolean;
}

/**
 * One worker: its machine icon with a status dot, its name and where it runs, its status, when
 * it was last seen, and its "⋯" menu (Replace token, Delete worker); below, the repositories
 * cloned on it (with their folders) and the names of the secrets it has.
 */
export function WorkerCard({
    workspaceId,
    worker,
    repositories,
    linkToPage = false,
}: WorkerCardProps) {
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
                    {linkToPage ? (
                        <Link
                            to={`${WorkspacePath.Workers}/$workerId`}
                            params={{ workerId: worker.id }}
                            className="hover:underline"
                        >
                            {worker.name}
                        </Link>
                    ) : (
                        worker.name
                    )}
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
function WorkerAbilities({
    worker,
    repositories,
}: Pick<WorkerCardProps, 'worker' | 'repositories'>) {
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
