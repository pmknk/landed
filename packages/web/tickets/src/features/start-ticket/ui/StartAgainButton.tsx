import type { TicketDetail } from '@landed/contracts';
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
import { RotateCw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { useStartTicket } from '../api/start-ticket.mutation';
import { refusalText } from './StartTicketButton';

export interface StartAgainButtonProps {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
}

/**
 * "Start again" on a ticket that is done or stopped, asked to confirm first: a new run from New
 * ticket on the pipeline as it is now, on the same branch. The runs so far stay on the page as
 * "Run 1", "Run 2"…
 */
export function StartAgainButton({ workspaceId, ticket }: StartAgainButtonProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const announce = useAnnounce();
    const start = useStartTicket(workspaceId, ticket.projectId, ticket.number);
    const [confirming, setConfirming] = useState(false);
    return (
        <>
            <Button type="button" variant="secondary" onClick={() => setConfirming(true)}>
                <RotateCw aria-hidden="true" />
                {t('again.button')}
            </Button>
            <AlertDialog open={confirming} onOpenChange={setConfirming}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t('again.title', { key: ticket.key })}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {t('again.text', {
                                run: ticket.runNumber + 1,
                                pipeline: ticket.pipelineName ?? '',
                            })}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                        <AlertDialogAction
                            loading={start.isPending}
                            onClick={(event) => {
                                event.preventDefault();
                                void start.mutateAsync('start-again').then(
                                    (started) => {
                                        announce(
                                            t('again.started', {
                                                key: ticket.key,
                                                run: started.runNumber,
                                            }),
                                            { snackbar: 'ok' },
                                        );
                                        setConfirming(false);
                                    },
                                    (error: unknown) => {
                                        announce(refusalText(t, error), { snackbar: 'err' });
                                        setConfirming(false);
                                    },
                                );
                            }}
                        >
                            {t('again.confirm')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
