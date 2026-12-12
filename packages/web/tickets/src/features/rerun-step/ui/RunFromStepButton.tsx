import { useState } from 'react';
import type { TicketDetail } from '@landed/contracts';
import { Button, type ButtonProps } from '@landed/design-system';
import { Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { RerunStepDialog } from './RerunStepDialog';

export interface RunFromStepButtonProps {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    /** An earlier block of the run (see `rerunOf`). */
    readonly nodeId: string;
    readonly variant?: ButtonProps['variant'];
    readonly size?: ButtonProps['size'];
}

/** "Run from this step" for an earlier block of the run, asked in a dialog first. */
export function RunFromStepButton({
    workspaceId,
    ticket,
    nodeId,
    variant = 'secondary',
    size,
}: RunFromStepButtonProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const [open, setOpen] = useState(false);
    return (
        <>
            <Button
                type="button"
                variant={variant}
                {...(size === undefined ? {} : { size })}
                onClick={() => setOpen(true)}
            >
                <Undo2 aria-hidden="true" />
                {t('rerun.runFrom.button')}
            </Button>
            <RerunStepDialog
                workspaceId={workspaceId}
                ticket={ticket}
                nodeId={nodeId}
                kind="runFrom"
                open={open}
                onOpenChange={setOpen}
            />
        </>
    );
}
