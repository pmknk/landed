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
import { useDeleteSkill } from '../api/delete-skill.mutation';

export interface DeleteSkillButtonProps {
    readonly workspaceId: string;
    readonly skill: { readonly id: string; readonly name: string };
    /** Once it is gone, e.g. to go back to the list. */
    readonly onDeleted: () => void;
}

/**
 * "Delete skill" and its confirmation. Deleting keeps the dialog open until the API answers;
 * then a snackbar says so. A failure says so in a snackbar.
 */
export function DeleteSkillButton({ workspaceId, skill, onDeleted }: DeleteSkillButtonProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const remove = useDeleteSkill(workspaceId);
    const [open, setOpen] = useState(false);

    async function confirm(): Promise<void> {
        if (remove.isPending) return;
        try {
            await remove.mutateAsync(skill.id);
            setOpen(false);
            announce(t('skill.deleted', { name: skill.name }), { snackbar: 'ok' });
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
                    {t('skill.delete')}
                </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        {t('skill.deleteTitle', { name: skill.name })}
                    </AlertDialogTitle>
                    <AlertDialogDescription>{t('skill.deleteText')}</AlertDialogDescription>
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
                        {t('skill.delete')}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
