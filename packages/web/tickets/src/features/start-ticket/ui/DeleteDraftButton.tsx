import type { TicketDetail } from '@landed/contracts';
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
} from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { useDeleteDraft } from '../api/delete-draft.mutation';

export interface DeleteDraftButtonProps {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    /** Once it is deleted, e.g. to go back to the tickets. */
    readonly onDeleted: () => void;
}

/** "Delete" on a draft, asked to confirm first. */
export function DeleteDraftButton({ workspaceId, ticket, onDeleted }: DeleteDraftButtonProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const announce = useAnnounce();
    const remove = useDeleteDraft(workspaceId, ticket.projectId, ticket.number);
    const [confirming, setConfirming] = useState(false);
    return (
        <>
            <Button
                type="button"
                variant="secondary"
                className="text-err-text"
                onClick={() => setConfirming(true)}
            >
                <Trash2 aria-hidden="true" />
                {t('draft.delete')}
            </Button>
            <AlertDialog open={confirming} onOpenChange={setConfirming}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('draft.deleteTitle', { key: ticket.key })}
                        </AlertDialogTitle>
                        <AlertDialogDescription>{t('draft.deleteText')}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            loading={remove.isPending}
                            onClick={(event) => {
                                event.preventDefault();
                                void remove.mutateAsync().then(
                                    () => {
                                        announce(t('draft.deleted', { key: ticket.key }), {
                                            snackbar: 'ok',
                                        });
                                        setConfirming(false);
                                        onDeleted();
                                    },
                                    () => announce(t('actions.failed'), { snackbar: 'err' }),
                                );
                            }}
                        >
                            {t('draft.delete')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
