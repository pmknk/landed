import { useMutation } from '@tanstack/react-query';
import { TestRun, type OpenFolderApp } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { ticketWorktreePath } from '../../../entities/ticket';

/** What to open: an app, and a repository's worktree (null: the ticket folder). */
export interface OpenFolderRequest {
    readonly app: OpenFolderApp;
    readonly repoKey: string | null;
}

/**
 * `POST …/tickets/:number/worktree/open`: an `openFolder` job on the ticket's worker; answers
 * its test run, which the caller follows. `422` `WorkerOffline` when the worker is not online.
 */
export function useOpenTicketFolder(workspaceId: string, projectId: string, number: number) {
    const api = useApiClient();
    return useMutation({
        mutationFn: (request: OpenFolderRequest) =>
            api.post(
                `${ticketWorktreePath(workspaceId, projectId, number)}/open`,
                request,
                TestRun,
            ),
    });
}
