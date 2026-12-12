import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AddWorkerDialog } from '../../../features/add-worker';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';

/** The "+" at the end of the navigation's "Workers" heading: opens the add-worker dialog. */
export function AddWorkerNavButton({ workspaceId }: { readonly workspaceId: string }) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const [open, setOpen] = useState(false);
    return (
        <>
            <button
                type="button"
                aria-label={t('nav.add')}
                title={t('nav.add')}
                onClick={() => setOpen(true)}
                className="inline-flex size-6 items-center justify-center rounded-ctl text-muted-foreground transition-colors hover:bg-muted-bg hover:text-foreground focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
            >
                <Plus aria-hidden="true" className="size-3.5" />
            </button>
            <AddWorkerDialog workspaceId={workspaceId} open={open} onOpenChange={setOpen} />
        </>
    );
}
