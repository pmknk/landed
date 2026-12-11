import { repoPathOf, type ItemKey, type RepoWriteResult } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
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
import { useApiClient } from '@landed/web-shell';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { writeRepoItem } from '../../../entities/test-run';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { Code } from '../../../shared/ui/Code';

export interface RemoveFromRepoButtonProps {
    readonly workspaceId: string;
    readonly repositoryId: string;
    readonly repositoryKey: string;
    readonly item: ItemKey;
    /** The worker that writes the branch; null when none with the repository is online. */
    readonly workerId: string | null;
    readonly onRemoved: (result: RepoWriteResult) => void;
}

/**
 * "Delete…" for an item in a repository and its confirmation, which names the path and the
 * branch: a pull request that removes it (the main branch keeps it until that is merged). The
 * dialog stays open while the worker works and says why when it fails.
 */
export function RemoveFromRepoButton({
    workspaceId,
    repositoryId,
    repositoryKey,
    item,
    workerId,
    onRemoved,
}: RemoveFromRepoButtonProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const [open, setOpen] = useState(false);
    const [working, setWorking] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const path = repoPathOf(item);

    async function confirm(): Promise<void> {
        if (working || workerId === null) return;
        setWorking(true);
        setError(null);
        try {
            const result = await writeRepoItem(
                api,
                workspaceId,
                { repositoryId, workerId },
                {
                    item,
                    files: null,
                    title: t('removeFromRepo.commitTitle', { path }),
                    body: t('removeFromRepo.prBody', { path }),
                    openPr: true,
                    draft: false,
                    remote: 'origin',
                    tokenSecret: 'GITHUB_TOKEN',
                },
            );
            setOpen(false);
            onRemoved(result);
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : t('failed'));
        } finally {
            setWorking(false);
        }
    }

    return (
        <AlertDialog
            open={open}
            onOpenChange={(next) => {
                if (!working) setOpen(next);
                if (!next) setError(null);
            }}
        >
            <AlertDialogTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    className="text-err-text"
                    disabled={workerId === null}
                >
                    <Trash2 aria-hidden="true" className="size-3.5!" />
                    {t('removeFromRepo.open')}
                </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        {t('removeFromRepo.title', { name: item.name })}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        <Trans
                            t={t}
                            i18nKey="removeFromRepo.text"
                            values={{ path: `${repositoryKey}/${path}` }}
                            components={{ code: <Code /> }}
                        />
                    </AlertDialogDescription>
                </AlertDialogHeader>
                {error && (
                    <Alert variant="err" role="alert">
                        <AlertDescription className="[overflow-wrap:anywhere]">
                            {error}
                        </AlertDescription>
                    </Alert>
                )}
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={working}>{t('cancel')}</AlertDialogCancel>
                    <AlertDialogAction
                        variant="destructive"
                        loading={working}
                        onClick={(event) => {
                            event.preventDefault();
                            void confirm();
                        }}
                    >
                        {t('removeFromRepo.confirm')}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
