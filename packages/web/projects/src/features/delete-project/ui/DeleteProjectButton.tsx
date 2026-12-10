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
import { PROJECTS_NAMESPACE } from '../../../shared/i18n/projects-messages';
import { useDeleteProject } from '../api/delete-project.mutation';

export interface DeleteProjectButtonProps {
    readonly workspaceId: string;
    readonly project: { readonly id: string; readonly name: string };
    /** Once it is gone, e.g. to go back to the list. */
    readonly onDeleted: () => void;
}

/**
 * "Delete project" and its confirmation. Deleting keeps the dialog open until the API answers;
 * then a snackbar says so. A failure says so in a snackbar.
 */
export function DeleteProjectButton({ workspaceId, project, onDeleted }: DeleteProjectButtonProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const announce = useAnnounce();
    const remove = useDeleteProject(workspaceId);
    const [open, setOpen] = useState(false);

    async function confirm(): Promise<void> {
        if (remove.isPending) return;
        try {
            await remove.mutateAsync(project.id);
            setOpen(false);
            announce(t('settings.deleted', { name: project.name }), { snackbar: 'ok' });
            onDeleted();
        } catch {
            announce(t('failed'), { snackbar: 'err' });
        }
    }

    return (
        <AlertDialog open={open} onOpenChange={setOpen}>
            <AlertDialogTrigger asChild>
                <Button type="button" variant="destructive">
                    <Trash2 aria-hidden="true" className="size-3.5!" />
                    {t('settings.delete')}
                </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        {t('settings.deleteTitle', { name: project.name })}
                    </AlertDialogTitle>
                    <AlertDialogDescription>{t('settings.deleteText')}</AlertDialogDescription>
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
                        {t('settings.delete')}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
