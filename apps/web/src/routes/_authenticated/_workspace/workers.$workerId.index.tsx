import { createFileRoute } from '@tanstack/react-router';
import { useCurrentSession } from '@landed/web-auth';
import { WorkerPage, WorkerTab } from '@landed/web-workers';

/** `/workers/$workerId`: one worker's page on its Overview tab, web-workers' `WorkerPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/workers/$workerId/')({
    component: WorkerOverviewRoute,
});

function WorkerOverviewRoute() {
    const { workspace } = Route.useRouteContext();
    const { workerId } = Route.useParams();
    const session = useCurrentSession();
    const navigate = Route.useNavigate();
    return (
        <WorkerPage
            workspaceId={workspace.workspace.id}
            workerId={workerId}
            currentUserId={session.data.user.id}
            tab={WorkerTab.Overview}
            onSelectSession={(sessionId) =>
                void navigate({
                    to: '/workers/$workerId/terminal',
                    params: { workerId },
                    search: sessionId === undefined ? {} : { session: sessionId },
                })
            }
        />
    );
}
