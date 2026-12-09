import { Button } from '@landed/design-system';
import { Laptop, Plug } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { anyOnline } from '../../../entities/worker';
import { AddWorkerDialog } from '../../../features/add-worker';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';
import { useHomeWorkers } from '../model/useHomeWorkers';

export interface NoWorkerConnectedProps {
    readonly workspaceId: string;
}

/**
 * While no worker of the workspace is online (once the list is read): a prominent card saying
 * Landed needs a worker to reach the code, with "Connect a worker", which opens the add-worker
 * dialog right here. Nothing once a worker is online, while the list loads or when it fails
 * (the workers block says so).
 */
export function NoWorkerConnected({ workspaceId }: NoWorkerConnectedProps) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const headingId = useId();
    const [adding, setAdding] = useState(false);
    const list = useHomeWorkers(workspaceId);
    if (!list.data || (anyOnline(list.data.workers) && !adding)) return null;

    return (
        <section
            aria-labelledby={headingId}
            className="relative flex flex-wrap items-center gap-x-5 gap-y-4 overflow-hidden rounded-box border border-warn-line bg-warn-bg/40 px-5 py-5"
        >
            <div
                aria-hidden="true"
                className="relative flex size-12 shrink-0 items-center justify-center rounded-box border border-line-2 bg-surface text-text-2"
            >
                <Laptop className="size-5" strokeWidth={1.75} />
                <span className="absolute -right-1.5 -bottom-1.5 inline-flex size-5 items-center justify-center rounded-full border-[1.5px] border-dashed border-warn bg-background text-warn-text">
                    <Plug className="size-2.5" strokeWidth={2.4} />
                </span>
            </div>
            <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-0.5">
                <h2 id={headingId} className="text-h2">
                    {t('home.notConnected.heading')}
                </h2>
                <p className="text-muted-foreground">{t('home.notConnected.text')}</p>
            </div>
            <Button type="button" className="font-medium" onClick={() => setAdding(true)}>
                {t('home.notConnected.action')}
                <span aria-hidden="true" className="arr">
                    →
                </span>
            </Button>
            <AddWorkerDialog workspaceId={workspaceId} open={adding} onOpenChange={setAdding} />
        </section>
    );
}
