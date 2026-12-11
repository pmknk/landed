import type { TicketDetail, TicketWorktree } from '@landed/contracts';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@landed/design-system';
import { ApiError, useAnnounce } from '@landed/web-shell';
import { useQueryClient } from '@tanstack/react-query';
import { FolderX } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TICKET_QUERY_ROOT } from '../../../entities/ticket';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { displayPath } from '../../../shared/lib/display-path';
import { useWorkerJob } from '../../../shared/lib/useWorkerJob';
import { useRemoveTicketWorktree } from '../api/remove-worktree.mutation';

const CONFLICT = 409;
const UNPROCESSABLE = 422;

/** A "More actions" entry: its label, icon and what choosing it does. */
export interface TicketMenuAction {
    readonly key: string;
    readonly label: string;
    readonly icon: ReactNode;
    readonly onSelect: () => void;
    readonly destructive?: boolean;
    readonly loading?: boolean;
    readonly loadingLabel?: string;
}

export interface RemoveWorktreeOptions {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    /** The ticket's folder; no action without one, or once it is removed. */
    readonly worktree: TicketWorktree | null;
    readonly workerName: string;
}

/**
 * "Remove worktree" for the ticket page's "More actions" menu, when the ticket has a folder on
 * its worker and does not run: a confirmation names the folder and says the branch is kept;
 * then a `removeWorktree` job goes to the worker, followed until it is over. Returns the menu
 * action (null when not offered) and the dialog, which lives outside the menu.
 */
export function useRemoveWorktreeAction({
    workspaceId,
    ticket,
    worktree,
    workerName,
}: RemoveWorktreeOptions): { action: TicketMenuAction | null; dialog: ReactNode } {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const announce = useAnnounce();
    const queryClient = useQueryClient();
    const [confirming, setConfirming] = useState(false);
    const remove = useRemoveTicketWorktree(workspaceId, ticket.projectId, ticket.number);
    const job = useWorkerJob(workspaceId, (run) => {
        void queryClient.invalidateQueries({ queryKey: TICKET_QUERY_ROOT });
        if (run.state === 'finished') {
            announce(t('worktree.remove.done', { key: ticket.key }), { snackbar: 'ok' });
        } else {
            announce(run.error ?? t('worktree.remove.failed'), { snackbar: 'err' });
        }
    });
    const running = ticket.status === 'running' || ticket.status === 'waiting';
    const offered =
        worktree !== null && worktree.removedAt === null && !running && ticket.status !== 'draft';
    const busy = remove.isPending || job.following || (worktree?.removing ?? false);
    const path = worktree === null ? '' : displayPath(worktree.ticketDir, worktree.home);

    async function confirm(): Promise<void> {
        try {
            const run = await remove.mutateAsync();
            job.follow(run.id);
            setConfirming(false);
        } catch (error) {
            const status = error instanceof ApiError ? error.status : 0;
            announce(
                t(
                    status === CONFLICT
                        ? 'worktree.remove.busy'
                        : status === UNPROCESSABLE
                          ? 'worktree.remove.offline'
                          : 'worktree.remove.failed',
                ),
                { snackbar: 'err' },
            );
        }
    }

    const dialog = (
        <AlertDialog open={confirming} onOpenChange={setConfirming}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        {t('worktree.remove.title', { key: ticket.key })}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        {t('worktree.remove.body', { worker: workerName })}{' '}
                        <code className="font-mono text-mono-sm [overflow-wrap:anywhere]">
                            {path}
                        </code>
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <p className="text-text-2">
                    {t('worktree.remove.branchKept', { branch: ticket.branch })}
                </p>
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
                        {t('worktree.remove.confirm')}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );

    return {
        action: offered
            ? {
                  key: 'remove-worktree',
                  label: t('worktree.remove.action'),
                  icon: <FolderX aria-hidden="true" />,
                  destructive: true,
                  loading: busy,
                  loadingLabel: t('worktree.remove.removing'),
                  onSelect: () => setConfirming(true),
              }
            : null,
        dialog,
    };
}
