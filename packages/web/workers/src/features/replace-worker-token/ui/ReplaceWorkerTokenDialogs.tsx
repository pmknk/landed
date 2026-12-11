import type { IssuedWorkerToken, WorkerSummary } from '@landed/contracts';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    Button,
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';
import { TokenAndCommand } from '../../../shared/ui/TokenAndCommand';
import { useReplaceWorkerToken } from '../api/replace-worker-token.mutation';

export interface ReplaceWorkerTokenDialogsProps {
    readonly workspaceId: string;
    readonly worker: Pick<WorkerSummary, 'id' | 'name'>;
    /** Whether the confirmation is open: the worker's menu opens it. */
    readonly confirming: boolean;
    readonly onConfirmingChange: (open: boolean) => void;
    /** Once the last dialog closes, so the menu's button can take focus back. */
    readonly onFinished?: () => void;
}

/**
 * "Replace token": first a confirmation saying the old token stops working at once, so a
 * worker running with it stops; then, once replaced, the new token and the command that starts
 * the worker with it, each with Copy, in the add-worker dialog's look, and Done. A failure keeps
 * the confirmation open and says so in a snackbar. The token lives in this component's state
 * only, gone once the dialog closes.
 */
export function ReplaceWorkerTokenDialogs({
    workspaceId,
    worker,
    confirming,
    onConfirmingChange,
    onFinished,
}: ReplaceWorkerTokenDialogsProps) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const announce = useAnnounce();
    const replace = useReplaceWorkerToken(workspaceId);
    const [issued, setIssued] = useState<IssuedWorkerToken | null>(null);

    async function confirm(): Promise<void> {
        if (replace.isPending) return;
        try {
            const answer = await replace.mutateAsync(worker.id);
            setIssued(answer);
            onConfirmingChange(false);
            announce(t('replace.replaced', { name: worker.name }));
        } catch {
            announce(t('failed'), { snackbar: 'err' });
        }
    }

    function closeToken(): void {
        setIssued(null);
        onFinished?.();
    }

    return (
        <>
            <AlertDialog
                open={confirming}
                onOpenChange={(open) => {
                    onConfirmingChange(open);
                    if (!open && !issued) onFinished?.();
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('replace.confirmTitle', { name: worker.name })}
                        </AlertDialogTitle>
                        <AlertDialogDescription>{t('replace.confirmText')}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('replace.cancel')}</AlertDialogCancel>
                        <AlertDialogAction
                            loading={replace.isPending}
                            onClick={(event) => {
                                // Stays open until the new token is there, or says it failed.
                                event.preventDefault();
                                void confirm();
                            }}
                        >
                            {t('replace.confirm')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
            <Dialog open={issued !== null} onOpenChange={(open) => !open && closeToken()}>
                <DialogContent closeLabel={t('add.close')} className="max-w-[36.25rem] gap-0 p-0">
                    <DialogHeader className="px-5 pt-5">
                        <DialogTitle className="text-h2">
                            {t('replace.title', { name: worker.name })}
                        </DialogTitle>
                        <DialogDescription className="text-text-2">
                            {t('replace.text', { name: worker.name })}
                        </DialogDescription>
                    </DialogHeader>
                    <DialogBody className="px-5 py-[1.125rem]">
                        {issued && <TokenAndCommand token={issued.token} />}
                    </DialogBody>
                    <DialogFooter className="border-t border-line px-5 py-3.5">
                        <Button type="button" onClick={closeToken}>
                            {t('replace.done')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
