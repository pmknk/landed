import { OpenFolderApp, type WorkerPlatform } from '@landed/contracts';
import {
    Button,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { Code, ExternalLink, Folder, MousePointer2, SquareTerminal } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';
import { useFollowTestRun, useOpenFolderOnWorker } from '../api/open-folder.mutation';

/** One folder the menu opens, with how it is labelled. */
export interface MachineFolder {
    readonly path: string;
    readonly label: string;
}

const APP_ICONS: Record<OpenFolderApp, ReactNode> = {
    vscode: <Code aria-hidden="true" />,
    cursor: <MousePointer2 aria-hidden="true" />,
    terminal: <SquareTerminal aria-hidden="true" />,
    files: <Folder aria-hidden="true" />,
};

export interface OpenOnMachineMenuProps {
    readonly workspaceId: string;
    readonly workerId: string;
    readonly workerName: string;
    readonly platform: WorkerPlatform | null;
    /** The worker's repository folders. */
    readonly folders: readonly MachineFolder[];
    /** The worker is not online. */
    readonly disabled: boolean;
}

/**
 * "Open on the machine": opens one of the worker's repository folders in VS Code, Cursor, a
 * terminal app or the file manager on that machine (an `openFolder` job, followed to its end and
 * announced). It opens the app on the computer, not in the browser.
 */
export function OpenOnMachineMenu({
    workspaceId,
    workerId,
    workerName,
    platform,
    folders,
    disabled,
}: OpenOnMachineMenuProps) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const announce = useAnnounce();
    const open = useOpenFolderOnWorker(workspaceId, workerId);
    const job = useFollowTestRun(workspaceId, (run) => {
        if (run.state === 'finished') {
            announce(t('openOnMachine.done', { worker: workerName }), { snackbar: 'ok' });
        } else {
            announce(run.error ?? t('openOnMachine.failed'), { snackbar: 'err' });
        }
    });
    const busy = open.isPending || job.following;
    const appName = (app: OpenFolderApp) =>
        app === 'files'
            ? t(
                  platform === 'darwin'
                      ? 'openOnMachine.finder'
                      : platform === 'win32'
                        ? 'openOnMachine.explorer'
                        : 'openOnMachine.fileManager',
              )
            : t(`openOnMachine.apps.${app}`);

    const choose = (app: OpenFolderApp, path: string) =>
        open.mutate(
            { app, path },
            {
                onSuccess: (run) => job.follow(run.id),
                onError: () => announce(t('openOnMachine.failed'), { snackbar: 'err' }),
            },
        );

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    type="button"
                    variant="secondary"
                    disabled={disabled || folders.length === 0}
                    loading={busy}
                    loadingLabel={t('openOnMachine.opening')}
                >
                    {!busy && <ExternalLink aria-hidden="true" />}
                    {t('openOnMachine.button')}
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="end"
                aria-label={t('openOnMachine.menu', { worker: workerName })}
                className="min-w-64"
            >
                {folders.map((folder, index) => (
                    <Fragment key={folder.path}>
                        {index > 0 && <DropdownMenuSeparator />}
                        <DropdownMenuGroup>
                            <DropdownMenuLabel className="font-mono text-small">
                                {folder.label}
                            </DropdownMenuLabel>
                            {OpenFolderApp.options.map((app) => (
                                <DropdownMenuItem
                                    key={app}
                                    onSelect={() => choose(app, folder.path)}
                                    aria-label={t('openOnMachine.itemIn', {
                                        app: appName(app),
                                        folder: folder.label,
                                    })}
                                >
                                    {APP_ICONS[app]}
                                    {appName(app)}
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuGroup>
                    </Fragment>
                ))}
                <p className="border-t border-line px-2 pt-1.5 pb-1 text-[0.71875rem] text-faint">
                    {t('openOnMachine.note')}
                </p>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
