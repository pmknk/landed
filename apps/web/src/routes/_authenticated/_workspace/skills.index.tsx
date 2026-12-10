import { createFileRoute } from '@tanstack/react-router';
import { SkillsPage } from '@landed/web-library';

/** `/skills`: the shown workspace's skills, web-library's `SkillsPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/skills/')({
    component: SkillsRoute,
});

function SkillsRoute() {
    const { workspace } = Route.useRouteContext();
    return <SkillsPage workspaceId={workspace.workspace.id} />;
}
