import {
    TicketList,
    type PagePermission,
    type Project,
    type TicketSummary,
} from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

// The postMessage bridge between a page's sandboxed frame and Landed. The frame has no
// network (CSP `connect-src 'none'`) and no session; it asks the host:
//   frame → host  { type: 'landed:request', id, method, params }
//   host → frame  { type: 'landed:response', id, ok, data | error }
// The host answers only what the page's APPROVED permissions allow, as the person viewing it
// may see it (the host calls Landed's API with their own session, never handing it over).

export interface BridgeRequest {
    readonly type: 'landed:request';
    readonly id: number | string;
    readonly method: string;
    readonly params?: unknown;
}

export const isBridgeRequest = (value: unknown): value is BridgeRequest =>
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'landed:request' &&
    ['number', 'string'].includes(typeof (value as { id?: unknown }).id) &&
    typeof (value as { method?: unknown }).method === 'string';

export interface BridgeContext {
    readonly api: ApiClient;
    readonly workspaceId: string;
    readonly projects: readonly Project[];
    readonly permissions: readonly PagePermission[];
}

/** A refusal the page gets as `error`. */
export class BridgeRefusal extends Error {}

const projectParam = (params: unknown): string => {
    const project = (params as { project?: unknown } | undefined)?.project;
    if (typeof project !== 'string' || project === '') {
        throw new BridgeRefusal('params.project is required');
    }
    return project;
};

const sameProject = (a: string, project: Project) =>
    [project.key, project.name].some((one) => one.toLowerCase() === a.toLowerCase());

async function ticketsOf(context: BridgeContext, key: string, kind: PagePermission['kind']) {
    const allowed = context.permissions.some(
        (permission) =>
            permission.kind === kind &&
            'project' in permission &&
            permission.project.toLowerCase() === key.toLowerCase(),
    );
    const project = context.projects.find((one) => sameProject(key, one));
    if (!allowed) throw new BridgeRefusal(`This page may not ${kind} ${key}.`);
    if (!project) throw new BridgeRefusal(`No project ${key} in this workspace.`);
    const list = await context.api.get(
        `/workspaces/${encodeURIComponent(context.workspaceId)}/projects/${encodeURIComponent(project.id)}/tickets`,
        TicketList,
    );
    return { project, tickets: list.tickets };
}

const ticketView = (ticket: TicketSummary) => ({
    key: ticket.key,
    number: ticket.number,
    title: ticket.title,
    status: ticket.status,
    type: ticket.type,
    labels: ticket.labels,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
});

/** Answers one request, or throws a `BridgeRefusal`. */
export async function answer(context: BridgeContext, request: BridgeRequest): Promise<unknown> {
    switch (request.method) {
        case 'tickets.list': {
            const { project, tickets } = await ticketsOf(
                context,
                projectParam(request.params),
                'tickets:read',
            );
            return { project: project.key, tickets: tickets.map(ticketView) };
        }
        case 'runs.list': {
            const { project, tickets } = await ticketsOf(
                context,
                projectParam(request.params),
                'runs:read',
            );
            return {
                project: project.key,
                runs: tickets
                    .filter(({ status }) => status === 'running' || status === 'waiting')
                    .map((ticket) => ({
                        ...ticketView(ticket),
                        step: ticket.currentNodeTitle,
                    })),
            };
        }
        case 'worker.http': {
            const params = request.params as { method?: unknown; path?: unknown } | undefined;
            const allowed = context.permissions.some(
                (permission) =>
                    permission.kind === 'worker:http' &&
                    permission.method === params?.method &&
                    permission.path === params?.path,
            );
            if (!allowed) throw new BridgeRefusal('This page may not call that endpoint.');
            throw new BridgeRefusal('Calls to the worker are not available yet.');
        }
        default:
            throw new BridgeRefusal(`Unknown method ${request.method}.`);
    }
}
