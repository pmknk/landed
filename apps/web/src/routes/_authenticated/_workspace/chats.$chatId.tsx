import { createFileRoute } from '@tanstack/react-router';
import { AgentChatPage } from '@landed/web-assistant';

/** `/chats/$chatId`: one chat with an agent, web-assistant's `AgentChatPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/chats/$chatId')({
    component: AgentChatRoute,
});

function AgentChatRoute() {
    const { workspace } = Route.useRouteContext();
    const { chatId } = Route.useParams();
    return (
        // Another chat starts afresh.
        <AgentChatPage key={chatId} workspaceId={workspace.workspace.id} chatId={chatId} />
    );
}
