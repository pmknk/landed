import { createFileRoute } from '@tanstack/react-router';
import { LiveSkillPage } from '@landed/web-library';

/** `/skills/global/$workerId/$folder`: a Global skill, read live, web-library's `LiveSkillPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/skills/global/$workerId/$folder')({
    component: GlobalSkillRoute,
});

function GlobalSkillRoute() {
    const { workspace } = Route.useRouteContext();
    const { workerId, folder } = Route.useParams();
    return (
        <LiveSkillPage
            key={`${workerId}/${folder}`}
            workspaceId={workspace.workspace.id}
            target={{ location: 'global', workerId, folder }}
        />
    );
}
