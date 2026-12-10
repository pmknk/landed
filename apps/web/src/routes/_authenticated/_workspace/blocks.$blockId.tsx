import { createFileRoute } from '@tanstack/react-router';
import { BlockEditorPage } from '@landed/web-library';

/** `/blocks/$blockId`: one block's editor, web-library's `BlockEditorPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/blocks/$blockId')({
    component: BlockEditorRoute,
});

function BlockEditorRoute() {
    const { workspace } = Route.useRouteContext();
    const { blockId } = Route.useParams();
    return <BlockEditorPage workspaceId={workspace.workspace.id} blockId={blockId} />;
}
