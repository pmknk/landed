import type { RepositoryUse } from '@landed/contracts';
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
import { repositoryInUseOf, repositoryUseText } from '../../../shared/lib/repository-form';
import { useDeleteRepository } from '../api/repository.mutations';

export interface DeleteRepositoryButtonProps {
    readonly workspaceId: string;
    readonly repository: { readonly id: string; readonly key: string };
    /** Once it is gone, e.g. to go back to the list. */
    readonly onDeleted: () => void;
}

/**
 * "Delete repository" and its confirmation. A repository that projects or steps use is not
 * deleted: the dialog lists what uses it instead. Its folders on the workers are not touched.
 */
export function DeleteRepositoryButton({
    workspaceId,
    repository,
    onDeleted,
}: DeleteRepositoryButtonProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const announce = useAnnounce();
    const remove = useDeleteRepository(workspaceId, repository.id);
    const [open, setOpen] = useState(false);
    const [inUse, setInUse] = useState<readonly RepositoryUse[] | null>(null);

    async function confirm(): Promise<void> {
        if (remove.isPending) return;
        try {
            await remove.mutateAsync();
            setOpen(false);
            announce(t('repository.deleted', { key: repository.key }), { snackbar: 'ok' });
            onDeleted();
        } catch (error) {
            const uses = repositoryInUseOf(error);
            if (uses) setInUse(uses);
            else announce(t('failed'), { snackbar: 'err' });
        }
    }

    return (
        <AlertDialog
            open={open}
            onOpenChange={(next) => {
                setOpen(next);
                if (!next) setInUse(null);
            }}
        >
            <AlertDialogTrigger asChild>
                <Button type="button" variant="destructive">
                    <Trash2 aria-hidden="true" className="size-3.5!" />
                    {t('repository.delete')}
                </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        {t('repository.deleteTitle', { key: repository.key })}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        {inUse === null ? t('repository.deleteText') : t('repository.inUse')}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                {inUse !== null && (
                    <ul
                        role="alert"
                        className="flex list-disc flex-col gap-1 ps-5 text-small text-err-text"
                    >
                        {inUse.map((use) => (
                            <li key={`${use.kind}-${use.ownerId}-${use.nodeId ?? ''}`}>
                                {t(`repository.useKind.${use.kind}`)}: {repositoryUseText(use)}
                            </li>
                        ))}
                    </ul>
                )}
                <AlertDialogFooter>
                    <AlertDialogCancel>{t(inUse === null ? 'cancel' : 'close')}</AlertDialogCancel>
                    {inUse === null && (
                        <AlertDialogAction
                            variant="destructive"
                            loading={remove.isPending}
                            onClick={(event) => {
                                event.preventDefault();
                                void confirm();
                            }}
                        >
                            {t('repository.delete')}
                        </AlertDialogAction>
                    )}
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
