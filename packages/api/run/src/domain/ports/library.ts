import type { TicketLibrary } from '@landed/contracts';

/** What the run context reads of the library: its agents, skills and blocks. */
export interface Library {
    /** Everything the workspace's library holds, as its member `userId` sees it. */
    contentsOf(userId: string, workspaceId: string): Promise<TicketLibrary>;
}
