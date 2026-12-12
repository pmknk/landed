import { queryOptions } from '@tanstack/react-query';
import { InboxAgentUpdate } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';
import { INBOX_QUERY_ROOT, inboxItemApiPath } from '../../../entities/inbox';

/** How often the notice is read again while the question is open, in milliseconds. */
const AGENT_UPDATE_POLL_MS = 10_000;

/**
 * `GET …/inbox/:itemId/agent-update`: whether answering this agent question resumes the agent
 * with a newer version of it; null otherwise.
 */
export const agentUpdateQuery = (api: ApiClient, workspaceId: string, itemId: string) =>
    queryOptions({
        queryKey: [...INBOX_QUERY_ROOT, workspaceId, itemId, 'agent-update'],
        queryFn: ({ signal }) =>
            api.get(`${inboxItemApiPath(workspaceId, itemId)}/agent-update`, InboxAgentUpdate, {
                signal,
            }),
        refetchInterval: AGENT_UPDATE_POLL_MS,
    });
