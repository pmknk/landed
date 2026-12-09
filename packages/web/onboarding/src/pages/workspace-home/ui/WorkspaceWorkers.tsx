import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { WorkerSummary } from '@landed/contracts';
import { Button, Skeleton } from '@landed/design-system';
import { COMMON_NAMESPACE, LoadFailed, useApiClient } from '@landed/web-shell';
import { Laptop, Plug } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
    anyOnline,
    relativeTime,
    useNow,
    workerQueries,
    WorkerStatusBadge,
} from '../../../entities/worker';
import { OnboardingPath } from '../../../shared/config/onboarding-path';
import { ONBOARDING_NAMESPACE } from '../../../shared/i18n/onboarding-messages';

/** How often the home reads the workers again, so a worker going on or off line shows. */
const REFRESH_INTERVAL_MS = 15_000;

export interface WorkspaceWorkersProps {
    readonly workspaceId: string;
    /** What shows below once a worker is online: the home's own empty state. */
    readonly whenOnline: ReactNode;
}

/**
 * The workspace's workers on its home, read every 15 s: a compact list when it has any, then,
 * until one is online, a card saying Landed needs one, with "Connect a worker"; once one is
 * online, `whenOnline` instead.
 */
export function WorkspaceWorkers({ workspaceId, whenOnline }: WorkspaceWorkersProps) {
    const { t } = useTranslation(COMMON_NAMESPACE);
    const list = useQuery({
        ...workerQueries.list(useApiClient(), workspaceId),
        refetchInterval: REFRESH_INTERVAL_MS,
    });

    if (list.isPending) {
        return (
            <div aria-busy="true" className="flex flex-col gap-3">
                <p className="sr-only">{t('pending')}</p>
                <Skeleton className="h-40 rounded-panel" />
            </div>
        );
    }
    if (list.isError) return <LoadFailed onRetry={() => void list.refetch()} />;

    const { workers } = list.data;
    return (
        <>
            {workers.length > 0 && <WorkerList workers={workers} />}
            {anyOnline(workers) ? whenOnline : <NoWorkerConnected />}
        </>
    );
}

/** The workers, newest first: name, status, where each runs and when it was last seen. */
function WorkerList({ workers }: { readonly workers: readonly WorkerSummary[] }) {
    const { t, i18n } = useTranslation(ONBOARDING_NAMESPACE);
    const headingId = useId();
    const now = useNow(REFRESH_INTERVAL_MS);

    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-3">
                <h2 id={headingId} className="text-h2">
                    {t('workers.heading')}
                </h2>
                <span className="text-small text-muted-foreground">
                    {t('workers.count', { count: workers.length })}
                </span>
            </div>
            <ul className="flex flex-col rounded-panel border border-line">
                {workers.map((worker) => (
                    <li
                        key={worker.id}
                        className="flex items-start gap-3 border-b border-line px-4 py-3 last:border-b-0"
                    >
                        <span
                            aria-hidden="true"
                            className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-ctl border border-line bg-surface text-text-2"
                        >
                            <Laptop className="size-4" />
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                <span className="font-medium [overflow-wrap:anywhere]">
                                    {worker.name}
                                </span>
                                <WorkerStatusBadge status={worker.status} />
                            </div>
                            <p className="flex flex-wrap gap-x-3 text-small text-muted-foreground">
                                {worker.host && (
                                    <span className="font-mono [overflow-wrap:anywhere]">
                                        {worker.host.hostname} · {worker.host.os}
                                    </span>
                                )}
                                <span>
                                    {worker.lastSeenAt
                                        ? t('workers.lastSeen', {
                                              time: relativeTime(
                                                  worker.lastSeenAt,
                                                  now,
                                                  i18n.language,
                                              ),
                                          })
                                        : t('workers.neverSeen')}
                                </span>
                            </p>
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
}

/** No worker is online: Landed cannot reach the code, so the way to connect one. */
function NoWorkerConnected() {
    const { t } = useTranslation(ONBOARDING_NAMESPACE);
    const headingId = useId();
    return (
        <section
            aria-labelledby={headingId}
            className="flex flex-col items-center gap-3.5 rounded-panel border border-dashed border-line-3 px-6 py-12 text-center"
        >
            <div
                aria-hidden="true"
                className="relative flex size-14 items-center justify-center rounded-box border border-line-2 bg-surface text-text-2"
            >
                <Laptop className="size-6" strokeWidth={1.75} />
                <span className="absolute -right-2 -bottom-2 inline-flex size-6 items-center justify-center rounded-full border-[1.5px] border-dashed border-warn bg-background text-warn-text">
                    <Plug className="size-3" strokeWidth={2.4} />
                </span>
            </div>
            <h2 id={headingId} className="mt-2 text-h2">
                {t('workers.none.heading')}
            </h2>
            <p className="max-w-105 text-muted-foreground">{t('workers.none.text')}</p>
            <Button asChild size="lg" className="mt-1.5">
                <Link to={OnboardingPath.ConnectWorker}>
                    {t('workers.none.action')}
                    <span aria-hidden="true" className="arr">
                        →
                    </span>
                </Link>
            </Button>
        </section>
    );
}
