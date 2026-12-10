import { createFileRoute, notFound } from '@tanstack/react-router';
import { TicketMap } from '@landed/web-pipeline';
import { TicketPage } from '@landed/web-tickets';

/** A ticket number: 1, 2, 3… */
const TICKET_NUMBER = /^[1-9]\d{0,8}$/;

/** `/projects/$projectId/tickets/$ticketNumber`: one ticket, web-tickets' `TicketPage`. */
export const Route = createFileRoute(
    '/_authenticated/_workspace/projects/$projectId/tickets/$ticketNumber',
)({
    beforeLoad: ({ params }) => {
        if (!TICKET_NUMBER.test(params.ticketNumber)) throw notFound();
    },
    component: TicketRoute,
});

function TicketRoute() {
    const { workspace } = Route.useRouteContext();
    const { projectId, ticketNumber } = Route.useParams();
    return (
        <TicketPage
            // Another ticket starts afresh.
            key={`${projectId}:${ticketNumber}`}
            workspaceId={workspace.workspace.id}
            projectId={projectId}
            ticketNumber={Number(ticketNumber)}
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
