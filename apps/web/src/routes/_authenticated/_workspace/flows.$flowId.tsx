import { createFileRoute } from '@tanstack/react-router';
import { FlowEditorPage, QuickAgentDialog } from '@landed/web-library';
import { PipelineUsedIn, SubPipelineEditor } from '@landed/web-pipeline';

/**
 * `/flows/$flowId`: one flow's map, web-library's `FlowEditorPage` with web-pipeline's map
 * editor and its "Used in": the projects' pipelines that use it.
 */
export const Route = createFileRoute('/_authenticated/_workspace/flows/$flowId')({
    component: FlowEditorRoute,
});

function FlowEditorRoute() {
    const { workspace } = Route.useRouteContext();
    const { flowId } = Route.useParams();
    const workspaceId = workspace.workspace.id;
    return (
        <FlowEditorPage
            workspaceId={workspaceId}
            flowId={flowId}
            usedInPipelines={
                <PipelineUsedIn workspaceId={workspaceId} item="block" itemId={flowId} />
            }
            flowEditor={(props) => (
                <SubPipelineEditor
                    {...props}
                    newAgent={(slot) => <QuickAgentDialog workspaceId={workspaceId} {...slot} />}
                />
            )}
        />
    );
}
