import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
    Button,
} from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useDeleteBlock } from '../api/delete-block.mutation';

export interface DeleteBlockButtonProps {
    readonly workspaceId: string;
    readonly block: { readonly id: string; readonly name: string; readonly kind?: string };
    /** Once it is gone, e.g. to go back to the list. */
    readonly onDeleted: () => void;
}

/**
 * "Delete block" (a flow's: "Delete flow") and its confirmation. Deleting keeps the dialog open until the API answers;
 * then a snackbar says so. A failure says so in a snackbar.
 */
export function DeleteBlockButton({ workspaceId, block, onDeleted }: DeleteBlockButtonProps) {
    // A flow is named a flow in every word of it.
    const noun = block.kind === 'subpipeline' ? 'flow' : 'block';
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const remove = useDeleteBlock(workspaceId);
    const [open, setOpen] = useState(false);

    async function confirm(): Promise<void> {
        if (remove.isPending) return;
        try {
            await remove.mutateAsync(block.id);
            setOpen(false);
            announce(t(`${noun}.deleted`, { name: block.name }), { snackbar: 'ok' });
            onDeleted();
        } catch {
            announce(t('failed'), { snackbar: 'err' });
        }
    }

    return (
        <AlertDialog open={open} onOpenChange={setOpen}>
            <AlertDialogTrigger asChild>
                <Button type="button" variant="ghost" className="text-err-text">
                    <Trash2 aria-hidden="true" className="size-3.5!" />
                    {t(`${noun}.delete`)}
                </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        {t(`${noun}.deleteTitle`, { name: block.name })}
                    </AlertDialogTitle>
                    <AlertDialogDescription>{t(`${noun}.deleteText`)}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                    <AlertDialogAction
                        variant="destructive"
                        loading={remove.isPending}
                        onClick={(event) => {
                            event.preventDefault();
                            void confirm();
                        }}
                    >
                        {t(`${noun}.delete`)}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
