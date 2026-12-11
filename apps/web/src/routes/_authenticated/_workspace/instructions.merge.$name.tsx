import { createFileRoute } from '@tanstack/react-router';
import { MergeFileItemsPage } from '@landed/web-library';

/** `/instructions/merge/$name`: every copy of an instruction, merged into one, web-library's `MergeFileItemsPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/instructions/merge/$name')({
    component: MergeInstructionsRoute,
});

function MergeInstructionsRoute() {
    const { workspace } = Route.useRouteContext();
    const { name } = Route.useParams();
    return (
        <MergeFileItemsPage
            key={name}
            workspaceId={workspace.workspace.id}
            kind="instruction"
            name={name}
        />
    );
}
