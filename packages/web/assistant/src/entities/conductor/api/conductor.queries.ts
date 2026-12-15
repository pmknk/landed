import { queryOptions } from '@tanstack/react-query';
import {
    ConductorSessionList,
    ConductorSessionView,
    ConductorTypeSettings,
} from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';
import { z } from 'zod';

/** The root of every Conductor query key. */
export const CONDUCTOR_QUERY_ROOT = ['conductor'] as const;

/** How often a session that is not over is read again, in ms. */
const LIVE_POLL_MS = 1_500;
/** How often the sessions list is read again, in ms. */
const LIST_POLL_MS = 10_000;

/** `/workspaces/:workspaceId/conductor`. */
export const conductorPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/conductor`;

export const sessionPath = (workspaceId: string, sessionId: string): string =>
    `${conductorPath(workspaceId)}/sessions/${encodeURIComponent(sessionId)}`;

const isOver = (session: ConductorSessionView | undefined): boolean =>
    session !== undefined && ['done', 'stopped', 'failed'].includes(session.state.status);

export const conductorQueries = {
    /** `GET …/conductor/sessions`: the workspace's sessions, waiting ones first; polled. */
    list: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...CONDUCTOR_QUERY_ROOT, 'list', workspaceId],
            queryFn: ({ signal }) =>
                api.get(`${conductorPath(workspaceId)}/sessions`, ConductorSessionList, { signal }),
            refetchInterval: LIST_POLL_MS,
        }),
    /** One session, by its id or by its ticket's key (`FCA-12`); polled until it is over. */
    detail: (api: ApiClient, workspaceId: string, idOrKey: string) =>
        queryOptions({
            queryKey: [...CONDUCTOR_QUERY_ROOT, 'detail', workspaceId, idOrKey],
            queryFn: ({ signal }) =>
                api.get(
                    /^[0-9a-f-]{36}$/i.test(idOrKey)
                        ? sessionPath(workspaceId, idOrKey)
                        : `${conductorPath(workspaceId)}/tickets/${encodeURIComponent(idOrKey)}`,
                    ConductorSessionView,
                    { signal },
                ),
            refetchInterval: (query) => (isOver(query.state.data) ? 15_000 : LIVE_POLL_MS),
        }),
    /** A project's ticket types that run "Dynamic (Conductor)". */
    types: (api: ApiClient, workspaceId: string, projectId: string) =>
        queryOptions({
            queryKey: [...CONDUCTOR_QUERY_ROOT, 'types', workspaceId, projectId],
            queryFn: ({ signal }) =>
                api.get(
                    `${conductorPath(workspaceId)}/projects/${encodeURIComponent(projectId)}/types`,
                    z.array(ConductorTypeSettings),
                    { signal },
                ),
        }),
};
