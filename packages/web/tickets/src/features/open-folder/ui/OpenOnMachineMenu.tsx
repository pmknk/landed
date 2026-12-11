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
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { useWorkerJob } from '../../../shared/lib/useWorkerJob';
import { useOpenTicketFolder } from '../api/open-folder.mutation';

/** One folder the menu opens: a repository's worktree, or the ticket folder (`repoKey` null). */
export interface OpenTarget {
    readonly repoKey: string | null;
    readonly label: string;
}

export interface OpenOnMachineMenuProps {
    readonly workspaceId: string;
    readonly projectId: string;
    readonly number: number;
    readonly targets: readonly OpenTarget[];
    readonly workerName: string;
    /** The worker's platform, to call the file manager by its name (Finder on macOS). */
    readonly platform: WorkerPlatform | null;
    /** The worker is not online: the menu cannot be opened. */
    readonly disabled: boolean;
}

const APP_ICONS: Record<OpenFolderApp, ReactNode> = {
    vscode: <Code aria-hidden="true" />,
    cursor: <MousePointer2 aria-hidden="true" />,
    terminal: <SquareTerminal aria-hidden="true" />,
    files: <Folder aria-hidden="true" />,
};

/**
 * "Open on the machine": a menu of the apps a folder opens in on the ticket's worker — VS Code,
 * Cursor, Terminal and Finder (File Explorer, File manager) — for each folder when there are
 * several. A choice sends an `openFolder` job to the worker, followed until it is over; the
 * outcome is announced (with the worker's error, e.g. an app that is not installed).
 */
export function OpenOnMachineMenu({
    workspaceId,
    projectId,
    number,
    targets,
    workerName,
    platform,
    disabled,
}: OpenOnMachineMenuProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const announce = useAnnounce();
    const open = useOpenTicketFolder(workspaceId, projectId, number);
    const job = useWorkerJob(workspaceId, (run) => {
        if (run.state === 'finished') {
            announce(t('worktree.open.done', { worker: workerName }), { snackbar: 'ok' });
        } else {
            announce(run.error ?? t('worktree.open.failed'), { snackbar: 'err' });
        }
    });
    const busy = open.isPending || job.following;
    const filesName = t(
        platform === 'darwin'
            ? 'worktree.open.finder'
            : platform === 'win32'
              ? 'worktree.open.explorer'
              : 'worktree.open.fileManager',
    );
    const appName = (app: OpenFolderApp) =>
        app === 'files' ? filesName : t(`worktree.open.apps.${app}`);

    function choose(app: OpenFolderApp, repoKey: string | null) {
        open.mutate(
            { app, repoKey },
            {
                onSuccess: (run) => job.follow(run.id),
                onError: () => announce(t('worktree.open.failed'), { snackbar: 'err' }),
            },
        );
    }

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={disabled}
                    loading={busy}
                    loadingLabel={t('worktree.open.opening')}
                >
                    {!busy && <ExternalLink aria-hidden="true" />}
                    {t('worktree.open.button')}
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="end"
                aria-label={t('worktree.open.menu', { worker: workerName })}
            >
                {targets.map((target, index) => (
                    <Fragment key={target.repoKey ?? '@ticket'}>
                        {index > 0 && <DropdownMenuSeparator />}
                        <DropdownMenuGroup>
                            {targets.length > 1 && (
                                <DropdownMenuLabel className="font-mono">
                                    {target.label}
                                </DropdownMenuLabel>
                            )}
                            {OpenFolderApp.options.map((app) => (
                                <DropdownMenuItem
                                    key={app}
                                    onSelect={() => choose(app, target.repoKey)}
                                    {...(targets.length > 1
                                        ? {
                                              'aria-label': t('worktree.open.itemIn', {
                                                  app: appName(app),
                                                  folder: target.label,
                                              }),
                                          }
                                        : {})}
                                >
                                    {APP_ICONS[app]}
                                    {appName(app)}
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuGroup>
                    </Fragment>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
