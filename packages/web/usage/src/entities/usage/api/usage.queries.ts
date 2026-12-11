import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { UsageLive, UsageSummary, type UsageRange } from '@landed/contracts';
import { apiUrl, type ApiClient } from '@landed/web-shell';

/** What the page is filtered by: the period, and a project, a worker or a person (or all). */
export interface UsageFilters {
    readonly range: UsageRange;
    readonly projectId: string | null;
    readonly workerId: string | null;
    readonly personId: string | null;
}

/** How often the summary is read again, and the live view. */
export const SUMMARY_REFRESH_MS = 30_000;
export const LIVE_REFRESH_MS = 5_000;

const UsageQueryKey = { All: 'usage', Summary: 'summary', Live: 'live' } as const;

/** The reader's time zone, in which days and hours are counted. */
const timeZone = (): string => {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
        return 'UTC';
    }
};

/** `?range=…&projectId=…` of a filter: only what is set, and the time zone with a period. */
function searchOf(filters: UsageFilters, withRange: boolean): string {
    const search = new URLSearchParams();
    if (withRange) {
        search.set('range', filters.range);
        search.set('tz', timeZone());
    }
    if (filters.projectId) search.set('projectId', filters.projectId);
    if (filters.workerId) search.set('workerId', filters.workerId);
    if (filters.personId) search.set('personId', filters.personId);
    const text = search.toString();
    return text === '' ? '' : `?${text}`;
}

const usagePath = (workspaceId: string) => `/workspaces/${encodeURIComponent(workspaceId)}/usage`;

/** The CSV download of the period's records under the filters. */
export const usageCsvUrl = (workspaceId: string, filters: UsageFilters): string =>
    apiUrl(`${usagePath(workspaceId)}/export.csv${searchOf(filters, true)}`);

/**
 * The page's two reads. Both keep showing the last answer while a new one loads (a new filter,
 * a refresh), so nothing flashes: only the first load has no data.
 */
export const usageQueries = {
    /** `GET …/usage`: the period's totals, series and tables; again every 30 s and on focus. */
    summary: (api: ApiClient, workspaceId: string, filters: UsageFilters) =>
        queryOptions({
            queryKey: [UsageQueryKey.All, UsageQueryKey.Summary, workspaceId, filters],
            queryFn: ({ signal }) =>
                api.get(`${usagePath(workspaceId)}${searchOf(filters, true)}`, UsageSummary, {
                    signal,
                }),
            placeholderData: keepPreviousData,
            refetchInterval: SUMMARY_REFRESH_MS,
            refetchOnWindowFocus: true,
        }),
    /** `GET …/usage/live`: the last hour and the runs going now; again every 5 s. */
    live: (api: ApiClient, workspaceId: string, filters: UsageFilters) =>
        queryOptions({
            queryKey: [
                UsageQueryKey.All,
                UsageQueryKey.Live,
                workspaceId,
                filters.projectId,
                filters.workerId,
                filters.personId,
            ],
            queryFn: ({ signal }) =>
                api.get(`${usagePath(workspaceId)}/live${searchOf(filters, false)}`, UsageLive, {
                    signal,
                }),
            placeholderData: keepPreviousData,
            refetchInterval: LIVE_REFRESH_MS,
            refetchOnWindowFocus: true,
        }),
};
