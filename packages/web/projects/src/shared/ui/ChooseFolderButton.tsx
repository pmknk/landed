import { workerPlatformOf, type WorkerSummary } from '@landed/contracts';
import { Button } from '@landed/design-system';
import { isOnline } from '@landed/web-workers';
import { FolderOpen } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { PROJECTS_NAMESPACE } from '../i18n/projects-messages';
import { usePickFolder, type PickFolderEnd } from '../lib/usePickFolder';

export interface ChooseFolderButtonProps {
    readonly workspaceId: string;
    /** The worker whose folder dialog opens; none picked yet when undefined. */
    readonly worker: WorkerSummary | undefined;
    /** What the repository is called, for the button's accessible name. */
    readonly repositoryLabel: string;
    /** Told once how the dialog ended. */
    readonly onEnd: (end: PickFolderEnd) => void;
}

/**
 * "Choose in Finder…" on a macOS worker, "Choose folder…" on any other: opens the folder
 * dialog on the worker's own machine. While it is open it says so, with Cancel; while the
 * worker is not online it is disabled, with a hint to start the worker.
 */
export function ChooseFolderButton({
    workspaceId,
    worker,
    repositoryLabel,
    onEnd,
}: ChooseFolderButtonProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const hintId = useId();
    const picker = usePickFolder(workspaceId, onEnd);
    const workerName = worker?.name ?? '';
    const label =
        worker !== undefined && workerPlatformOf(worker.host) === 'darwin'
            ? t('chooseFolder.finder')
            : t('chooseFolder.folder');

    if (picker.waiting) {
        return (
            <span className="flex flex-wrap items-center gap-2 text-small text-text-2">
                <span role="status" className="flex items-center gap-1.5">
                    <span
                        aria-hidden="true"
                        className="size-2 animate-pulse rounded-full bg-link motion-reduce:animate-none"
                    />
                    {t('chooseFolder.waiting', { worker: workerName })}
                </span>
                <Button type="button" variant="secondary" size="sm" onClick={picker.cancel}>
                    {t('cancel')}
                </Button>
            </span>
        );
    }
    const online = worker !== undefined && isOnline(worker);
    return (
        <span className="flex flex-wrap items-center justify-end gap-2">
            {!online && (
                <span id={hintId} className="text-small text-muted-foreground">
                    {t('chooseFolder.offline')}
                </span>
            )}
            <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!online}
                aria-describedby={online ? undefined : hintId}
                aria-label={t('chooseFolder.label', { label, repository: repositoryLabel })}
                onClick={() => {
                    if (worker !== undefined) picker.start(worker.id);
                }}
            >
                <FolderOpen aria-hidden="true" />
                {label}
            </Button>
        </span>
    );
}
