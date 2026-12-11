import { isTicketFinished, type TicketDetail } from '@landed/contracts';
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
import { RotateCcw, Square } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { useActOnTicket, type TicketAction } from '../api/act-on-ticket.mutation';

export interface TicketActionsProps {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
}

/**
 * The ticket's actions: "Retry" for a stuck ticket (runs its stuck block again) and "Stop
 * ticket" while it is not over, asked to confirm first. Nothing once it is done or stopped.
 */
export function TicketActions({ workspaceId, ticket }: TicketActionsProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const announce = useAnnounce();
    const act = useActOnTicket(workspaceId, ticket.projectId, ticket.number);
    const [confirming, setConfirming] = useState(false);
    if (isTicketFinished(ticket.status)) return null;

    async function run(action: TicketAction): Promise<void> {
        try {
            await act.mutateAsync(action);
            announce(t(`actions.${action}Done`, { key: ticket.key }), { snackbar: 'ok' });
        } catch {
            announce(t('actions.failed'), { snackbar: 'err' });
        }
    }

    return (
        <div className="flex flex-wrap items-center gap-2">
            {ticket.status === 'stuck' && ticket.reason?.code !== 'ticketBudget' && (
                <Button
                    type="button"
                    variant="secondary"
                    loading={act.isPending && act.variables === 'retry'}
                    loadingLabel=""
                    onClick={() => void run('retry')}
                >
                    <RotateCcw aria-hidden="true" />
                    {t('actions.retry')}
                </Button>
            )}
            <Button
                type="button"
                variant="secondary"
                className="text-err-text"
                onClick={() => setConfirming(true)}
            >
                <Square aria-hidden="true" />
                {t('actions.stop')}
            </Button>
            <AlertDialog open={confirming} onOpenChange={setConfirming}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('actions.stopTitle', { key: ticket.key })}
                        </AlertDialogTitle>
                        <AlertDialogDescription>{t('actions.stopBody')}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            loading={act.isPending}
                            onClick={(event) => {
                                event.preventDefault();
                                void run('stop').then(() => setConfirming(false));
                            }}
                        >
                            {t('actions.stop')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
