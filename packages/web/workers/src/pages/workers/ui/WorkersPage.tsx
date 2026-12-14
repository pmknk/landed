import { useQuery } from '@tanstack/react-query';
import { Button } from '@landed/design-system';
import {
    COMMON_NAMESPACE,
    LoadFailed,
    useApiClient,
    useDesktopBridge,
    useDocumentTitle,
} from '@landed/web-shell';
import { Plus, ShieldCheck } from 'lucide-react';
import { useId, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { localWorkerIds, useLocalWorkers } from '../../../entities/local-worker';
import { isOnline, workerQueries, workerRepositoriesQuery } from '../../../entities/worker';
import { AddLocalWorkerDialog } from '../../../features/add-local-worker';
import { AddWorkerDialog } from '../../../features/add-worker';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';
import { LocalWorkersSection } from '../../../widgets/local-workers';
import { OtherMachinesSection } from '../../../widgets/other-machines';
import { WorkerCard } from '../../../widgets/worker-card';

/** How often the page reads the workers again, and moves "last seen" on. */
const REFRESH_INTERVAL_MS = 10_000;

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
    return useDesktopBridge() === null ? (
        <BrowserWorkersPage workspaceId={workspaceId} />
    ) : (
        <DesktopWorkersPage workspaceId={workspaceId} />
    );
}

/**
 * `/workers` in Landed Desktop: "Add local worker", then "On this computer" (the workers the
 * app runs here, live) and "Other machines" (the rest, how to connect one, network access).
 */
function DesktopWorkersPage({ workspaceId }: WorkersPageProps) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    useDocumentTitle(t('title'));
    const api = useApiClient();
    const [adding, setAdding] = useState(false);
    const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
    const local = useLocalWorkers();
    const list = useQuery({
        ...workerQueries.list(api, workspaceId),
        refetchInterval: REFRESH_INTERVAL_MS,
    });
    const localIds = localWorkerIds(local.workers);
    const others = (list.data?.workers ?? []).filter((worker) => !localIds.has(worker.id));
    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="flex min-w-0 flex-col gap-1">
                    <h1 className="text-h1 tracking-[-0.015em]">{t('heading')}</h1>
                    <p className="text-muted-foreground">{t('local.subtitle')}</p>
                </div>
                <Button type="button" className="font-medium" onClick={() => setAdding(true)}>
                    <Plus aria-hidden="true" strokeWidth={2.2} className="size-3.5!" />
                    {t('local.addButton')}
                </Button>
            </div>
            {local.workers === undefined ? (
                <span aria-hidden="true" className="m-skel h-[10rem] w-full rounded-box" />
            ) : (
                <LocalWorkersSection
                    workers={local.workers}
                    summaries={list.data?.workers ?? []}
                    added={added}
                />
            )}
            <OtherMachinesSection workspaceId={workspaceId} workers={others} />
            <AddLocalWorkerDialog
                open={adding}
                onOpenChange={setAdding}
                workers={local.workers ?? []}
                onAdded={(names) => setAdded((current) => new Set([...current, ...names]))}
            />
        </div>
    );
}

/** `/workers` in a browser: every worker of the workspace as a card. */
function BrowserWorkersPage({ workspaceId }: WorkersPageProps) {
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
                                linkToPage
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
