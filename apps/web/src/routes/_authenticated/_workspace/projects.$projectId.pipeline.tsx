import { createFileRoute, redirect } from '@tanstack/react-router';

/** `/projects/$projectId/pipeline`: the old address of a project's one pipeline; now its list. */
export const Route = createFileRoute('/_authenticated/_workspace/projects/$projectId/pipeline')({
    beforeLoad: ({ params }) => {
        throw redirect({
            to: '/projects/$projectId/pipelines',
            params: { projectId: params.projectId },
            replace: true,
        });
    },
});
