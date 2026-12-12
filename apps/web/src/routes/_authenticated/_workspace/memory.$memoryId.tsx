import { createFileRoute } from '@tanstack/react-router';
import { MemoryEditorPage } from '@landed/web-library';

/** `/memory/$memoryId`: one memory's editor, web-library's `MemoryEditorPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/memory/$memoryId')({
    component: MemoryEditorRoute,
});

function MemoryEditorRoute() {
    const { workspace } = Route.useRouteContext();
    const { memoryId } = Route.useParams();
    return (
        <MemoryEditorPage key={memoryId} workspaceId={workspace.workspace.id} memoryId={memoryId} />
    );
}
