import { createFileRoute } from '@tanstack/react-router';
import { TestDetailPage } from '@landed/web-library';

/** `/tests/$testId`: one test, web-library's `TestDetailPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/tests/$testId')({
    component: TestDetailRoute,
});

function TestDetailRoute() {
    const { workspace } = Route.useRouteContext();
    const { testId } = Route.useParams();
    return <TestDetailPage key={testId} workspaceId={workspace.workspace.id} testId={testId} />;
}
