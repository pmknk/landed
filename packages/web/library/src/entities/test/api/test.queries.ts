import { queryOptions } from '@tanstack/react-query';
import { TestDetail, TestEnvironmentEntry, TestList, TicketTests } from '@landed/contracts';
import { apiUrl, type ApiClient } from '@landed/web-shell';
import { z } from 'zod';

/** The segments of the test query keys; every one is keyed under `All`. */
const TestQueryKey = {
    All: 'tests',
    List: 'list',
    Detail: 'detail',
    Ticket: 'ticket',
    Environments: 'environments',
} as const;

/** The root of every test query key, to invalidate them all at once. */
export const TEST_QUERY_ROOT = [TestQueryKey.All] as const;

/** `/workspaces/:workspaceId/tests`. */
export const testsPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/tests`;

/** `/workspaces/:workspaceId/tests/:testId`. */
export const testPath = (workspaceId: string, testId: string): string =>
    `${testsPath(workspaceId)}/${encodeURIComponent(testId)}`;

/** The address of a result's screenshot, for an `<img>`. */
export const testImageUrl = (workspaceId: string, imageId: string): string =>
    apiUrl(`${testsPath(workspaceId)}/images/${encodeURIComponent(imageId)}`);

const EnvironmentList = z.object({ environments: z.array(TestEnvironmentEntry) });

export const testQueries = {
    /** `GET …/tests`: active Landed tests and every machine's, with their last results. */
    list: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...TEST_QUERY_ROOT, TestQueryKey.List, workspaceId],
            queryFn: ({ signal }) => api.get(testsPath(workspaceId), TestList, { signal }),
        }),
    /** `GET …/tests/:testId`: the test, its versions and its recent results. */
    detail: (api: ApiClient, workspaceId: string, testId: string) =>
        queryOptions({
            queryKey: [...TEST_QUERY_ROOT, TestQueryKey.Detail, workspaceId, testId],
            queryFn: ({ signal }) => api.get(testPath(workspaceId, testId), TestDetail, { signal }),
        }),
    /** `GET …/tests/tickets/:ticketId`: a ticket's results, drafts and pending revisions. */
    ticket: (api: ApiClient, workspaceId: string, ticketId: string) =>
        queryOptions({
            queryKey: [...TEST_QUERY_ROOT, TestQueryKey.Ticket, workspaceId, ticketId],
            queryFn: ({ signal }) =>
                api.get(
                    `${testsPath(workspaceId)}/tickets/${encodeURIComponent(ticketId)}`,
                    TicketTests,
                    {
                        signal,
                    },
                ),
        }),
    /** `GET …/tests/environments`: skills with `kind: test-environment`, wherever they live. */
    environments: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...TEST_QUERY_ROOT, TestQueryKey.Environments, workspaceId],
            queryFn: ({ signal }) =>
                api.get(`${testsPath(workspaceId)}/environments`, EnvironmentList, { signal }),
        }),
};
