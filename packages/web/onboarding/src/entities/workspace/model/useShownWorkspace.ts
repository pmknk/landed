import { useSuspenseQuery } from '@tanstack/react-query';
import type { Role } from '@landed/contracts';
import { sessionQueries } from '@landed/web-auth';
import { useApiClient } from '@landed/web-shell';
import { shownWorkspace } from './shown-workspace';

export interface ShownWorkspaceSummary {
    /** The workspace's id; none for a session without a workspace. */
    readonly id: string | undefined;
    /** The workspace's name as stored; empty for a session without a workspace. */
    readonly name: string;
    /** The user's role in it; none for a session without a workspace. */
    readonly role: Role | undefined;
}

/**
 * The shown workspace's id, name and the user's role in it, from the session the route has
 * loaded (web-auth's session entity, ADR 0016).
 */
export function useShownWorkspace(): ShownWorkspaceSummary {
    const { data: session } = useSuspenseQuery(sessionQueries.currentSession(useApiClient()));
    const workspace = shownWorkspace(session);
    return {
        id: workspace?.workspace.id,
        name: workspace?.workspace.name ?? '',
        role: workspace?.role,
    };
}
