import { createFileRoute } from '@tanstack/react-router';
import { BlockEditorPage } from '@landed/web-library';
import { PipelineUsedIn, SubPipelineEditor } from '@landed/web-pipeline';

/**
 * `/blocks/$blockId`: one block's editor, web-library's `BlockEditorPage`, with web-pipeline's
 * "Used in": the pipelines that use it. A sub-pipeline opens in web-pipeline's map editor.
 */
export const Route = createFileRoute('/_authenticated/_workspace/blocks/$blockId')({
    component: BlockEditorRoute,
});

function BlockEditorRoute() {
    const { workspace } = Route.useRouteContext();
    const { blockId } = Route.useParams();
    const workspaceId = workspace.workspace.id;
    return (
        <BlockEditorPage
            workspaceId={workspaceId}
            blockId={blockId}
            usedInPipelines={
                <PipelineUsedIn workspaceId={workspaceId} item="block" itemId={blockId} />
            }
            subPipelineEditor={(props) => <SubPipelineEditor {...props} />}
        />
    );
}
