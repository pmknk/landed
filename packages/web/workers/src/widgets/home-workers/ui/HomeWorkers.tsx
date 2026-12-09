import { Link } from '@tanstack/react-router';
import type { WorkerSummary } from '@landed/contracts';
import { COMMON_NAMESPACE, LoadFailed } from '@landed/web-shell';
import { Monitor } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { isOnline, workerDetails, WorkerStatusBadge } from '../../../entities/worker';
import { WORKERS_PATH } from '../../../shared/config/workers-path';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';
import { useHomeWorkers } from '../model/useHomeWorkers';

/** How many workers the home lists; the Workers page has them all. */
const MAX_SHOWN = 4;

export interface HomeWorkersProps {
    readonly workspaceId: string;
}

/**
 * The home's "Workers" panel: how many of the workspace's workers are online, a compact list
 * (name, status, where it runs; up to four, "and N more" for the rest) and "All workers", to
 * the Workers page. Read every 10 s.
 */
export function HomeWorkers({ workspaceId }: HomeWorkersProps) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const headingId = useId();
    const list = useHomeWorkers(workspaceId);
    const workers = list.data?.workers;
    const online = workers?.filter(isOnline).length ?? 0;

    return (
        <section
            aria-labelledby={headingId}
            className="flex min-w-0 flex-col overflow-hidden rounded-box border border-line bg-surface"
        >
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-4 py-3.5">
                <div className="flex items-baseline gap-2.5">
                    <h2 id={headingId} className="text-h2">
                        {t('home.heading')}
                    </h2>
                    {workers && workers.length > 0 && (
                        <span className="text-small text-muted-foreground">
                            {t('home.online', { online, count: workers.length })}
                        </span>
                    )}
                </div>
                <Link to={WORKERS_PATH} className="text-small">
                    {t('home.all')}
                </Link>
            </div>
            <div className="flex flex-col p-2">
                {workers ? (
                    workers.length > 0 ? (
                        <WorkerRows workers={workers} />
                    ) : (
                        <p className="px-2.5 py-6 text-center text-muted-foreground">
                            {t('home.none')}
                        </p>
                    )
                ) : list.isError ? (
                    <div className="p-2.5">
                        <LoadFailed onRetry={() => void list.refetch()} />
                    </div>
                ) : (
                    <div aria-busy="true" className="flex flex-col gap-1 p-1">
                        <p className="sr-only">{tCommon('pending')}</p>
                        <span aria-hidden="true" className="m-skel h-11 w-full" />
                        <span aria-hidden="true" className="m-skel h-11 w-full" />
                    </div>
                )}
            </div>
        </section>
    );
}

function WorkerRows({ workers }: { readonly workers: readonly WorkerSummary[] }) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const more = workers.length - MAX_SHOWN;
    return (
        <>
            <ul className="flex flex-col gap-0.5">
                {workers.slice(0, MAX_SHOWN).map((worker) => (
                    <li key={worker.id} className="flex items-center gap-3 rounded-ctl px-2.5 py-2">
                        <span
                            aria-hidden="true"
                            className="inline-flex size-8 shrink-0 items-center justify-center rounded-ctl bg-muted-bg text-text-2"
                        >
                            <Monitor className="size-4" strokeWidth={1.8} />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate font-medium">{worker.name}</span>
                            <span className="truncate font-mono text-[0.6875rem] leading-4 text-muted-foreground">
                                {worker.host ? workerDetails(worker) : t('metaUnknown')}
                            </span>
                        </span>
                        <WorkerStatusBadge status={worker.status} />
                    </li>
                ))}
            </ul>
            {more > 0 && (
                <p className="px-2.5 pt-1 pb-1.5 text-small text-muted-foreground">
                    {t('home.more', { count: more })}
                </p>
            )}
        </>
    );
}
