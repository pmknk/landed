import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { isTicketFinished, type ConductorSessionView } from '@landed/contracts';
import { ConductorSessionPage, type ConductorLogSlots } from '@landed/web-assistant';
import { TicketTestsPanel } from '@landed/web-library';
import { TicketMap } from '@landed/web-pipeline';
import { useApiClient } from '@landed/web-shell';
import { StepLogFull, StepLogTail, StepLogsScope, ticketQueries } from '@landed/web-tickets';

/**
 * `/conductor/$key`: a Conductor session by its ticket's key (`FCA-12`) or its id. The running
 * plan's map is web-pipeline's ticket map and the Tests sheet's drafts and results are
 * web-library's ticket tests panel, and the steps' live logs are web-tickets' run log views,
 * passed in as slots (ADR 0017).
 */
export const Route = createFileRoute('/_authenticated/conductor/$key')({
    component: ConductorSessionRoute,
});

function ConductorSessionRoute() {
    const { workspace } = Route.useRouteContext();
    const { key } = Route.useParams();
    const workspaceId = workspace.workspace.id;
    const logs: ConductorLogSlots = {
        scope: (session, children) => (
            <StepLogsScope
                workspaceId={workspaceId}
                projectId={session.projectId}
                ticketNumber={session.ticket.number}
                live={!isTicketFinished(session.ticket.status)}
                workerName={session.workerName}
            >
                {children}
            </StepLogsScope>
        ),
        tail: (runId, expanded) => <StepLogTail runId={runId} expanded={expanded} />,
        full: (stepId) => <StepLogFull nodeId={stepId} />,
    };
    return (
        <ConductorSessionPage
            key={key}
            workspaceId={workspaceId}
            idOrKey={key}
            role={workspace.role}
            renderRunMap={(session) => <RunMap workspaceId={workspaceId} session={session} />}
            renderTicketTests={(session) => (
                <TicketTestsPanel workspaceId={workspaceId} ticketId={session.ticket.id} />
            )}
            logs={logs}
        />
    );
}

function RunMap({
    workspaceId,
    session,
}: {
    readonly workspaceId: string;
    readonly session: ConductorSessionView;
}) {
    const api = useApiClient();
    const ticket = useQuery({
        ...ticketQueries.detail(api, workspaceId, session.projectId, session.ticket.number),
        refetchInterval: 3_000,
    });
    if (!ticket.data)
        return <span aria-hidden="true" className="m-skel block h-[30rem] w-full rounded-box" />;
    return (
        <TicketMap
            workspaceId={workspaceId}
            projectId={session.projectId}
            ticket={ticket.data}
            onNodeClick={() => undefined}
        />
    );
}
