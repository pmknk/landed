import { createFileRoute } from '@tanstack/react-router';
import { InstructionEditorPage } from '@landed/web-library';

/** `/instructions/$instructionId`: one Landed instruction's editor, web-library's `InstructionEditorPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/instructions/$instructionId')({
    component: InstructionEditorRoute,
});

function InstructionEditorRoute() {
    const { workspace } = Route.useRouteContext();
    const { instructionId } = Route.useParams();
    return (
        <InstructionEditorPage
            key={instructionId}
            workspaceId={workspace.workspace.id}
            instructionId={instructionId}
        />
    );
}
