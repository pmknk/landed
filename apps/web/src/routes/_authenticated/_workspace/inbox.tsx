import { createFileRoute } from '@tanstack/react-router';
import { PageApprovals, usePendingPages } from '@landed/web-pages';
import { InboxPage } from '@landed/web-tickets';

/** `?item=`: the Inbox item shown beside the list. */
export interface InboxSearch {
    readonly item?: string;
}

/** `/inbox`: what waits on a person in the workspace, web-tickets' `InboxPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/inbox')({
    validateSearch: (search: Record<string, unknown>): InboxSearch =>
        typeof search['item'] === 'string' && search['item'] !== '' ? { item: search['item'] } : {},
    component: InboxRoute,
});

function InboxRoute() {
    const { workspace } = Route.useRouteContext();
    const { item } = Route.useSearch();
    const navigate = Route.useNavigate();
    const pending = usePendingPages(workspace.workspace.id);
    return (
        <InboxPage
            workspaceId={workspace.workspace.id}
            itemId={item}
            approvals={{
                count: pending?.length,
                panel: <PageApprovals workspaceId={workspace.workspace.id} />,
            }}
            onSelect={(itemId) =>
                void navigate({ search: itemId === undefined ? {} : { item: itemId } })
            }
        />
    );
}
