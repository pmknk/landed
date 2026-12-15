import { createFileRoute, notFound } from '@tanstack/react-router';
import { TicketMap } from '@landed/web-pipeline';
import { TicketTestsBadge, TicketTestsPanel } from '@landed/web-library';
import { TicketPage } from '@landed/web-tickets';
import { OpenInConductorButton } from '@landed/web-assistant';

/** A ticket number: 1, 2, 3… */
const TICKET_NUMBER = /^[1-9]\d{0,8}$/;
/** A step of the Run tab: a run's id, or `all`. */
const STEP = /^(all|[0-9a-f-]{36})$/;

/** A run log entry's id. */
const ENTRY = /^[1-9]\d{0,15}$/;

/**
 * `?tab=run` opens the Run tab; `?step=` picks its step; `?entry=` shows one of its entries.
 * `?tab=tests` opens the Tests tab.
 */
export interface TicketSearch {
    readonly tab?: 'run' | 'tests';
    readonly step?: string;
    readonly entry?: number;
}

/** `/projects/$projectId/tickets/$ticketNumber`: one ticket, web-tickets' `TicketPage`. */
export const Route = createFileRoute(
    '/_authenticated/_workspace/projects/$projectId/tickets/$ticketNumber',
)({
    validateSearch: (search: Record<string, unknown>): TicketSearch =>
        search['tab'] === 'run'
            ? {
                  tab: 'run',
                  ...(typeof search['step'] === 'string' && STEP.test(search['step'])
                      ? { step: search['step'] }
                      : {}),
                  ...(ENTRY.test(String(search['entry'] ?? ''))
                      ? { entry: Number(search['entry']) }
                      : {}),
              }
            : search['tab'] === 'tests'
              ? { tab: 'tests' }
              : {},
    beforeLoad: ({ params }) => {
        if (!TICKET_NUMBER.test(params.ticketNumber)) throw notFound();
    },
    component: TicketRoute,
});

function TicketRoute() {
    const { workspace } = Route.useRouteContext();
    const { projectId, ticketNumber } = Route.useParams();
    const { tab, step, entry } = Route.useSearch();
    const navigate = Route.useNavigate();
    return (
        <TicketPage
            // Another ticket starts afresh.
            key={`${projectId}:${ticketNumber}`}
            workspaceId={workspace.workspace.id}
            projectId={projectId}
            ticketNumber={Number(ticketNumber)}
            tab={tab ?? 'overview'}
            step={step}
            entry={entry}
            onTab={(next) =>
                void navigate({ search: next === 'overview' ? {} : { tab: next }, replace: true })
            }
            renderHeaderActions={(ticket) => <OpenInConductorButton ticketKey={ticket.key} />}
            renderTests={{
                panel: (ticket) => (
                    <TicketTestsPanel workspaceId={workspace.workspace.id} ticketId={ticket.id} />
                ),
                badge: (ticket) => (
                    <TicketTestsBadge workspaceId={workspace.workspace.id} ticketId={ticket.id} />
                ),
            }}
            onStep={(next) =>
                void navigate({
                    search: next === undefined ? { tab: 'run' } : { tab: 'run', step: next },
                    replace: true,
                })
            }
            renderMap={({ ticket, onNodeClick, onNodeContextMenu }) => (
                <TicketMap
                    workspaceId={workspace.workspace.id}
                    projectId={projectId}
                    ticket={ticket}
                    onNodeClick={onNodeClick}
                    onNodeContextMenu={onNodeContextMenu}
                />
            )}
        />
    );
}
