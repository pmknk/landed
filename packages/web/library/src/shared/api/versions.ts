import { queryOptions } from '@tanstack/react-query';
import { ItemVersionList, type LibraryItemKind } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** `/workspaces/:workspaceId/{agents|skills|blocks}/:id/versions`. */
export const versionsPath = (workspaceId: string, kind: LibraryItemKind, itemId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/${kind}s/${encodeURIComponent(itemId)}/versions`;

export const versionQueries = {
    /** An agent's, a skill's or a block's saved versions, newest first. */
    list: (api: ApiClient, workspaceId: string, kind: LibraryItemKind, itemId: string) =>
        queryOptions({
            queryKey: ['library-versions', kind, workspaceId, itemId],
            queryFn: ({ signal }) =>
                api.get(versionsPath(workspaceId, kind, itemId), ItemVersionList, { signal }),
        }),
};
