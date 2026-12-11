import { createFileRoute } from '@tanstack/react-router';
import { MergeSkillsPage } from '@landed/web-library';

/** `/skills/merge/$folder`: a skill folder name's copies merged, web-library's `MergeSkillsPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/skills/merge/$folder')({
    component: MergeSkillsRoute,
});

function MergeSkillsRoute() {
    const { workspace } = Route.useRouteContext();
    const { folder } = Route.useParams();
    return <MergeSkillsPage key={folder} workspaceId={workspace.workspace.id} folder={folder} />;
}
