import type { TicketDetail } from '@landed/contracts';
import {
    Button,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@landed/design-system';
import { useApiClient } from '@landed/web-shell';
import { workerQueries } from '@landed/web-workers';
import { useQuery } from '@tanstack/react-query';
import { Ellipsis } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ticketWorktreeQueries } from '../../../entities/ticket';
import { usePinAgentsAction } from '../../../features/pin-agents';
import { useRemoveWorktreeAction } from '../../../features/remove-worktree';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';

/**
 * The ticket header's "More actions" icon button and menu: "Pin agent versions" (or "Use the
 * library's agents" while pinned), and "Remove worktree" (in red), offered while the ticket has
 * a folder on its worker and does not run. Nothing without an
 * action. A choice runs once the menu closed and focused its trigger again, so the dialog it
 * opens gives focus back there.
 */
export function TicketMoreActions({
    workspaceId,
    ticket,
}: {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const api = useApiClient();
    const triggerRef = useRef<HTMLButtonElement>(null);
    const chosen = useRef<(() => void) | null>(null);
    const answer = useQuery({
        ...ticketWorktreeQueries.detail(api, workspaceId, ticket.projectId, ticket.number),
        enabled: ticket.status !== 'draft',
    });
    const workers = useQuery(workerQueries.list(api, workspaceId));
    const worktree = answer.data?.worktree ?? null;
    const workerName =
        workers.data?.workers.find(({ id }) => id === worktree?.workerId)?.name ??
        t('worktree.unknownWorker');
    const remove = useRemoveWorktreeAction({ workspaceId, ticket, worktree, workerName });
    const pin = usePinAgentsAction({ workspaceId, ticket });
    const actions = [pin, remove.action].filter((action) => action !== null);
    return (
        <>
            {actions.length > 0 && (
                <TooltipProvider>
                    <DropdownMenu>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        ref={triggerRef}
                                        type="button"
                                        variant="secondary"
                                        size="icon"
                                        aria-label={t('actions.more')}
                                    >
                                        <Ellipsis aria-hidden="true" />
                                    </Button>
                                </DropdownMenuTrigger>
                            </TooltipTrigger>
                            <TooltipContent>{t('actions.more')}</TooltipContent>
                        </Tooltip>
                        <DropdownMenuContent
                            align="end"
                            onCloseAutoFocus={(event) => {
                                const run = chosen.current;
                                if (run === null) return;
                                chosen.current = null;
                                event.preventDefault();
                                triggerRef.current?.focus();
                                run();
                            }}
                        >
                            {actions.map((action) => (
                                <DropdownMenuItem
                                    key={action.key}
                                    variant={action.destructive ? 'destructive' : 'default'}
                                    loading={action.loading ?? false}
                                    {...(action.loadingLabel
                                        ? { loadingLabel: action.loadingLabel }
                                        : {})}
                                    onSelect={() => {
                                        chosen.current = action.onSelect;
                                    }}
                                >
                                    {!action.loading && action.icon}
                                    {action.label}
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </TooltipProvider>
            )}
            {remove.dialog}
        </>
    );
}
