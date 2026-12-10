import { TicketErrorCode } from '@landed/contracts';
import { Button, type ButtonProps } from '@landed/design-system';
import { ApiError, useAnnounce } from '@landed/web-shell';
import { Play } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { useStartTicket } from '../api/start-ticket.mutation';

export interface StartTicketButtonProps {
    readonly workspaceId: string;
    readonly projectId: string;
    readonly number: number;
    /** `WEB-12`, for what is said. */
    readonly ticketKey: string;
    readonly size?: ButtonProps['size'];
    readonly variant?: ButtonProps['variant'];
    /** The button's name says which ticket, where several are listed. */
    readonly named?: boolean;
}

/** "Start" on a draft: it runs from New ticket on the project's pipeline as it is now. */
export function StartTicketButton({
    workspaceId,
    projectId,
    number,
    ticketKey,
    size,
    variant,
    named = false,
}: StartTicketButtonProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const announce = useAnnounce();
    const start = useStartTicket(workspaceId, projectId, number);
    return (
        <Button
            type="button"
            size={size}
            variant={variant}
            loading={start.isPending}
            loadingLabel=""
            aria-label={named ? t('draft.startNamed', { key: ticketKey }) : undefined}
            onClick={() =>
                void start.mutateAsync('start').then(
                    () => announce(t('draft.started', { key: ticketKey }), { snackbar: 'ok' }),
                    (error: unknown) => announce(refusalText(t, error), { snackbar: 'err' }),
                )
            }
        >
            <Play aria-hidden="true" />
            {t('draft.start')}
        </Button>
    );
}

/** Why a start was refused, in words. */
export function refusalText(t: (key: string) => string, error: unknown): string {
    const code = error instanceof ApiError ? error.code : undefined;
    return code === TicketErrorCode.enum.PipelineNotReady ||
        code === TicketErrorCode.enum.ProjectNeedsWorker
        ? t(`newTicket.refused.${code}`)
        : t('actions.failed');
}
