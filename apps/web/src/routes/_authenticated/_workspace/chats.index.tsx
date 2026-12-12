import { createFileRoute } from '@tanstack/react-router';
import { ChatsPage } from '@landed/web-assistant';

/** `/chats`: the person's chats with agents, web-assistant's `ChatsPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/chats/')({
    component: ChatsRoute,
});

function ChatsRoute() {
    const { workspace } = Route.useRouteContext();
    return <ChatsPage workspaceId={workspace.workspace.id} />;
}
