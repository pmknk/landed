import type { TicketDetail } from '@landed/contracts';
import { useAnnounce } from '@landed/web-shell';
import { Pin, PinOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { useSetPinAgents } from '../api/pin-agents.mutation';

/** A "More actions" entry, as the ticket page's menu shows it. */
interface PinMenuAction {
    readonly key: string;
    readonly label: string;
    readonly icon: ReactNode;
    readonly onSelect: () => void;
    readonly destructive?: boolean;
    readonly loading?: boolean;
    readonly loadingLabel?: string;
}

/**
 * "Pin agent versions" for the ticket page's "More actions" menu: on, the ticket's next steps
 * run their agents as its run started with them; off (the default), each step takes the
 * library's agent as it is when the step begins. A step already running keeps its agent.
 */
export function usePinAgentsAction({
    workspaceId,
    ticket,
}: {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
}): PinMenuAction | null {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const announce = useAnnounce();
    const pin = useSetPinAgents(workspaceId, ticket.projectId, ticket.number);
    if (ticket.kind === 'task') return null;
    const pinned = ticket.pinAgents;
    return {
        key: 'pin-agents',
        label: pinned ? t('pinAgents.unpin') : t('pinAgents.pin'),
        icon: pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />,
        loading: pin.isPending,
        loadingLabel: t('pinAgents.saving'),
        onSelect: () => {
            pin.mutate(!pinned, {
                onSuccess: () =>
                    announce(t(pinned ? 'pinAgents.unpinned' : 'pinAgents.pinned'), {
                        snackbar: 'ok',
                    }),
                onError: () => announce(t('pinAgents.failed'), { snackbar: 'err' }),
            });
        },
    };
}
