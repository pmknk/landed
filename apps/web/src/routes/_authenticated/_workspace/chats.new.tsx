import { createFileRoute } from '@tanstack/react-router';
import { NewChatPage } from '@landed/web-assistant';
import { QuickAgentDialog } from '@landed/web-library';

/**
 * `/chats/new`: a new chat, web-assistant's `NewChatPage`; its "New agent…" opens web-library's
 * quick agent dialog (ADR 0017).
 */
export const Route = createFileRoute('/_authenticated/_workspace/chats/new')({
    component: NewChatRoute,
});

function NewChatRoute() {
    const { workspace } = Route.useRouteContext();
    const workspaceId = workspace.workspace.id;
    return (
        <NewChatPage
            workspaceId={workspaceId}
            role={workspace.role}
            renderNewAgentDialog={(props) => (
                <QuickAgentDialog workspaceId={workspaceId} {...props} />
            )}
        />
    );
}
