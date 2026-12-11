import { createFileRoute } from '@tanstack/react-router';
import { MergeFileItemsPage } from '@landed/web-library';

/** `/agents/merge/$name`: every copy of an agent name, merged into one, web-library's `MergeFileItemsPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/agents/merge/$name')({
    component: MergeAgentsRoute,
});

function MergeAgentsRoute() {
    const { workspace } = Route.useRouteContext();
    const { name } = Route.useParams();
    return (
        <MergeFileItemsPage
            key={name}
            workspaceId={workspace.workspace.id}
            kind="agent"
            name={name}
        />
    );
}
