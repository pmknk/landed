import { createFileRoute } from '@tanstack/react-router';
import { SkillEditorPage } from '@landed/web-library';

/** `/skills/$skillId`: one skill's editor, web-library's `SkillEditorPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/skills/$skillId')({
    component: SkillEditorRoute,
});

function SkillEditorRoute() {
    const { workspace } = Route.useRouteContext();
    const { skillId } = Route.useParams();
    return <SkillEditorPage workspaceId={workspace.workspace.id} skillId={skillId} />;
}
