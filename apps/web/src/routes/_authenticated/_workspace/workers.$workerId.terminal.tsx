import { createFileRoute } from '@tanstack/react-router';
import { useCurrentSession } from '@landed/web-auth';
import { WorkerPage, WorkerTab } from '@landed/web-workers';

/** `?session=`: the terminal shown on the Terminal tab. */
export interface WorkerTerminalSearch {
    readonly session?: string;
}

/** `/workers/$workerId/terminal`: one worker's Terminal tab, web-workers' `WorkerPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/workers/$workerId/terminal')({
    validateSearch: (search: Record<string, unknown>): WorkerTerminalSearch =>
        typeof search['session'] === 'string' && search['session'] !== ''
            ? { session: search['session'] }
            : {},
    component: WorkerTerminalRoute,
});

function WorkerTerminalRoute() {
    const { workspace } = Route.useRouteContext();
    const { workerId } = Route.useParams();
    const { session: sessionId } = Route.useSearch();
    const session = useCurrentSession();
    const navigate = Route.useNavigate();
    return (
        <WorkerPage
            workspaceId={workspace.workspace.id}
            workerId={workerId}
            currentUserId={session.data.user.id}
            tab={WorkerTab.Terminal}
            sessionId={sessionId}
            onSelectSession={(id) =>
                void navigate({ search: id === undefined ? {} : { session: id } })
            }
        />
    );
}
