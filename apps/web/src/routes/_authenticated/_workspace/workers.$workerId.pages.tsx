import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useCurrentSession } from '@landed/web-auth';
import { pageQueries, pagePath, WorkerPagesPanel } from '@landed/web-pages';
import { useApiClient } from '@landed/web-shell';
import { WorkerPage, WorkerTab } from '@landed/web-workers';

/** `/workers/$workerId/pages`: one worker's Pages tab, web-pages' panel in web-workers' page. */
export const Route = createFileRoute('/_authenticated/_workspace/workers/$workerId/pages')({
    component: WorkerPagesRoute,
});

function WorkerPagesRoute() {
    const { workspace } = Route.useRouteContext();
    const { workerId } = Route.useParams();
    const session = useCurrentSession();
    const navigate = Route.useNavigate();
    const workspaceId = workspace.workspace.id;
    const pages = useQuery(pageQueries.list(useApiClient(), workspaceId)).data?.pages ?? [];
    return (
        <WorkerPage
            workspaceId={workspaceId}
            workerId={workerId}
            currentUserId={session.data.user.id}
            tab={WorkerTab.Pages}
            onSelectSession={(id) =>
                void navigate({
                    to: '/workers/$workerId/terminal',
                    params: { workerId },
                    search: id === undefined ? {} : { session: id },
                })
            }
            pages={{
                count: pages.filter((page) => page.workerId === workerId).length,
                panel: (
                    <WorkerPagesPanel
                        workspaceId={workspaceId}
                        workerId={workerId}
                        onOpenPage={(pageId) => void navigate({ to: pagePath(pageId) })}
                    />
                ),
            }}
        />
    );
}
