import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { AgentChatPage, type ChatTicketSlotProps } from '@landed/web-assistant';
import { projectQueries } from '@landed/web-projects';
import { useApiClient } from '@landed/web-shell';
import { NewTicketDialog } from '@landed/web-tickets';

/**
 * `/chats/$chatId`: one chat with an agent, web-assistant's `AgentChatPage`; its "Turn into
 * ticket" opens web-tickets' New ticket dialog, filled in from the chat (ADR 0017).
 */
export const Route = createFileRoute('/_authenticated/_workspace/chats/$chatId')({
    component: AgentChatRoute,
});

function AgentChatRoute() {
    const { workspace } = Route.useRouteContext();
    const { chatId } = Route.useParams();
    const workspaceId = workspace.workspace.id;
    return (
        <AgentChatPage
            // Another chat starts afresh.
            key={chatId}
            workspaceId={workspaceId}
            chatId={chatId}
            role={workspace.role}
            renderTicketDialog={(props) => (
                <ChatTicketDialog workspaceId={workspaceId} {...props} />
            )}
        />
    );
}

function ChatTicketDialog({
    workspaceId,
    projectId,
    open,
    onOpenChange,
    prefill,
    onCreated,
}: ChatTicketSlotProps & { readonly workspaceId: string }) {
    const api = useApiClient();
    const project = useQuery(projectQueries.detail(api, workspaceId, projectId));
    if (!project.data) return null;
    return (
        <NewTicketDialog
            workspaceId={workspaceId}
            project={project.data}
            open={open}
            onOpenChange={onOpenChange}
            prefill={prefill}
            onCreated={onCreated}
        />
    );
}
