import { createFileRoute } from '@tanstack/react-router';
import { PageViewPage } from '@landed/web-pages';

/** `/pages/$pageId`: a page in its sandboxed frame, web-pages' `PageViewPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/pages/$pageId')({
    component: PageRoute,
});

function PageRoute() {
    const { workspace } = Route.useRouteContext();
    const { pageId } = Route.useParams();
    return <PageViewPage key={pageId} workspaceId={workspace.workspace.id} pageId={pageId} />;
}
