import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDesktopBridge } from '@landed/web-shell';
import { useLocalWorkers } from '../../../entities/local-worker';
import { AddLocalWorkerDialog } from '../../../features/add-local-worker';
import { AddWorkerDialog } from '../../../features/add-worker';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';

/**
 * The "+" at the end of the navigation's "Workers" heading: opens the add-worker dialog, or in
 * Landed Desktop "Add local worker".
 */
export function AddWorkerNavButton({ workspaceId }: { readonly workspaceId: string }) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const [open, setOpen] = useState(false);
    const desktop = useDesktopBridge() !== null;
    return (
        <>
            <button
                type="button"
                aria-label={t(desktop ? 'local.addButton' : 'nav.add')}
                title={t(desktop ? 'local.addButton' : 'nav.add')}
                onClick={() => setOpen(true)}
                className="inline-flex size-6 items-center justify-center rounded-ctl text-muted-foreground transition-colors hover:bg-muted-bg hover:text-foreground focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
            >
                <Plus aria-hidden="true" className="size-3.5" />
            </button>
            {desktop ? (
                <LocalWorkerDialog open={open} onOpenChange={setOpen} />
            ) : (
                <AddWorkerDialog workspaceId={workspaceId} open={open} onOpenChange={setOpen} />
            )}
        </>
    );
}

/** "Add local worker" with the local workers it checks names against. */
function LocalWorkerDialog({
    open,
    onOpenChange,
}: {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
}) {
    const { workers } = useLocalWorkers();
    return <AddLocalWorkerDialog open={open} onOpenChange={onOpenChange} workers={workers ?? []} />;
}
