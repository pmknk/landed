import type { WorkerSummary } from '@landed/contracts';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { useTranslation } from 'react-i18next';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';
import { useDeleteWorker } from '../api/delete-worker.mutation';

export interface DeleteWorkerDialogProps {
    readonly workspaceId: string;
    readonly worker: Pick<WorkerSummary, 'id' | 'name'>;
    /** Whether the confirmation is open: the worker's menu opens it. */
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** Once the worker is gone, so focus can go somewhere that still exists. */
    readonly onDeleted?: () => void;
}

/**
 * "Delete <worker>?": the worker's token stops working at once, so a worker running with it
 * stops, and this cannot be undone. Deleting keeps the dialog open until the API answers; then
 * the worker leaves the list and a snackbar says so. A failure says so in a snackbar.
 */
export function DeleteWorkerDialog({
    workspaceId,
    worker,
    open,
    onOpenChange,
    onDeleted,
}: DeleteWorkerDialogProps) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const announce = useAnnounce();
    const remove = useDeleteWorker(workspaceId);

    async function confirm(): Promise<void> {
        if (remove.isPending) return;
        try {
            await remove.mutateAsync(worker.id);
            onOpenChange(false);
            announce(t('delete.deleted', { name: worker.name }), { snackbar: 'ok' });
            onDeleted?.();
        } catch {
            announce(t('failed'), { snackbar: 'err' });
        }
    }

    return (
        <AlertDialog open={open} onOpenChange={onOpenChange}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t('delete.title', { name: worker.name })}</AlertDialogTitle>
                    <AlertDialogDescription>{t('delete.text')}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>{t('delete.cancel')}</AlertDialogCancel>
                    <AlertDialogAction
                        variant="destructive"
                        loading={remove.isPending}
                        onClick={(event) => {
                            event.preventDefault();
                            void confirm();
                        }}
                    >
                        {t('delete.confirm')}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
