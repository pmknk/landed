import { createFileRoute } from '@tanstack/react-router';
import { ConductorStartPage } from '@landed/web-assistant';

/** `/conductor/new`: "What should get done?" — web-assistant's Conductor start screen. */
export const Route = createFileRoute('/_authenticated/conductor/new')({
    component: ConductorNewRoute,
});

function ConductorNewRoute() {
    const { workspace } = Route.useRouteContext();
    return <ConductorStartPage workspaceId={workspace.workspace.id} />;
}
