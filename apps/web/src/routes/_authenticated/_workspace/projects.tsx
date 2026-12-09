import { createFileRoute } from '@tanstack/react-router';
import { ProjectsPage } from '@landed/web-workspace';

/** `/projects`: the workspace's projects; for now only their empty state. */
export const Route = createFileRoute('/_authenticated/_workspace/projects')({
    component: ProjectsPage,
});
