import { createFileRoute } from '@tanstack/react-router';
import { ChatSettingsSection } from '@landed/web-assistant';
import { DesktopSettingsSection } from '@landed/web-workers';
import { WorkspaceSettingsPage } from '@landed/web-workspace';

/**
 * `/settings`: the shown workspace's settings, its name and the rename form, then (in Landed
 * Desktop only) web-workers' Desktop section, then the limits of web-assistant's "Ask AI".
 */
export const Route = createFileRoute('/_authenticated/_workspace/settings')({
    component: SettingsRoute,
});

function SettingsRoute() {
    const { workspace } = Route.useRouteContext();
    return (
        <WorkspaceSettingsPage
            sections={
                <>
                    <DesktopSettingsSection />
                    <ChatSettingsSection
                        workspaceId={workspace.workspace.id}
                        role={workspace.role}
                    />
                </>
            }
        />
    );
}
