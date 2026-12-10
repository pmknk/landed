// The paths of the tickets package's pages.
import { WorkspacePath } from '@landed/web-shell';

/** `/projects/<id>/tickets/<number>`: one ticket's page. */
export const ticketPagePath = (projectId: string, number: number): string =>
    `${WorkspacePath.Projects}/${encodeURIComponent(projectId)}/tickets/${number}`;

/** `/projects/<id>`: the project's tickets. */
export const projectTicketsPath = (projectId: string): string =>
    `${WorkspacePath.Projects}/${encodeURIComponent(projectId)}`;

/** `/inbox`, with one item open when `itemId` is given. */
export const inboxPath = (itemId?: string): string =>
    itemId === undefined
        ? WorkspacePath.Inbox
        : `${WorkspacePath.Inbox}?item=${encodeURIComponent(itemId)}`;
