import { useState } from 'react';
import type { TicketDetail } from '@landed/contracts';
import { Button, type ButtonProps } from '@landed/design-system';
import { RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { restartableRun } from '../model/rerun';
import { RerunStepDialog } from './RerunStepDialog';

export interface RestartStepButtonProps {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    readonly variant?: ButtonProps['variant'];
    readonly size?: ButtonProps['size'];
}

/**
 * "Restart step" for the block the ticket is at (running, queued, waiting on a person or an
 * agent's question, stuck or stopped), asked in a dialog first. Nothing when there is none.
 */
export function RestartStepButton({
    workspaceId,
    ticket,
    variant = 'secondary',
    size,
}: RestartStepButtonProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const [open, setOpen] = useState(false);
    const run = restartableRun(ticket);
    if (run === null) return null;
    return (
        <>
            <Button
                type="button"
                variant={variant}
                {...(size === undefined ? {} : { size })}
                onClick={() => setOpen(true)}
            >
                <RotateCcw aria-hidden="true" />
                {t('rerun.restart.button')}
            </Button>
            <RerunStepDialog
                workspaceId={workspaceId}
                ticket={ticket}
                nodeId={run.nodeId}
                kind="restart"
                open={open}
                onOpenChange={setOpen}
            />
        </>
    );
}
