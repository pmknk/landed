import { WorkspacePath } from '@landed/web-shell';

/** `/pages/$pageId`: a page in its frame. */
export const pagePath = (pageId: string): string => `/pages/${encodeURIComponent(pageId)}`;

/** `/workers/$workerId/pages`: a worker's Pages tab. */
export const workerPagesPath = (workerId: string): string =>
    `${WorkspacePath.Workers}/${encodeURIComponent(workerId)}/pages`;
