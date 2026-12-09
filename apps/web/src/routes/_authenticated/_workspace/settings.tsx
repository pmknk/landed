import { createFileRoute } from '@tanstack/react-router';
import { WorkspaceSettingsPage } from '@landed/web-workspace';

/** `/settings`: the shown workspace's settings, its name and the rename form. */
export const Route = createFileRoute('/_authenticated/_workspace/settings')({
    component: WorkspaceSettingsPage,
});
