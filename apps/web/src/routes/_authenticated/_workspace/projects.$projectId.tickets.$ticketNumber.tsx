import { createFileRoute, notFound } from '@tanstack/react-router';
import { TicketMap } from '@landed/web-pipeline';
import { TicketPage } from '@landed/web-tickets';

/** A ticket number: 1, 2, 3… */
const TICKET_NUMBER = /^[1-9]\d{0,8}$/;
/** A step of the Run tab: a run's id, or `all`. */
const STEP = /^(all|[0-9a-f-]{36})$/;

/** `?tab=run` opens the Run tab; `?step=` picks its step. */
export interface TicketSearch {
    readonly tab?: 'run';
    readonly step?: string;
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
              }
            : {},
    beforeLoad: ({ params }) => {
        if (!TICKET_NUMBER.test(params.ticketNumber)) throw notFound();
    },
    component: TicketRoute,
});

function TicketRoute() {
    const { workspace } = Route.useRouteContext();
    const { projectId, ticketNumber } = Route.useParams();
    const { tab, step } = Route.useSearch();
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
            onTab={(next) =>
                void navigate({ search: next === 'run' ? { tab: 'run' } : {}, replace: true })
            }
            onStep={(next) =>
                void navigate({
                    search: next === undefined ? { tab: 'run' } : { tab: 'run', step: next },
                    replace: true,
                })
            }
            renderMap={({ ticket, onNodeClick }) => (
                <TicketMap
                    workspaceId={workspace.workspace.id}
                    projectId={projectId}
                    ticket={ticket}
                    onNodeClick={onNodeClick}
                />
            )}
        />
    );
}
