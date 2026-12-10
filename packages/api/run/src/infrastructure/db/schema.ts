import {
    index,
    integer,
    jsonb,
    pgTable,
    text,
    timestamp,
    uniqueIndex,
    uuid,
} from 'drizzle-orm/pg-core';

// The run context's tables only. No foreign key to another context's tables: a ticket's
// project, pipeline and library items are read through their contexts' public APIs when it
// starts, and copied onto it. Every instant is stored with its time zone and to the millisecond.

const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

/**
 * Tickets. `graph` and `library` are the pipeline and the library items it started with;
 * `run` is the engine's whole state (where it is, its loops, every run of a block), checked by
 * the contract's schema when it is read. `status` repeats `run.status` for the lists.
 */
export const tickets = pgTable(
    'tickets',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        projectId: uuid('project_id').notNull(),
        projectKey: text('project_key').notNull(),
        number: integer('number').notNull(),
        title: text('title').notNull(),
        description: text('description').notNull(),
        createdBy: uuid('created_by').notNull(),
        createdByName: text('created_by_name').notNull(),
        workerId: uuid('worker_id').notNull(),
        folder: text('folder').notNull(),
        mainBranch: text('main_branch').notNull(),
        pipelineVersion: integer('pipeline_version').notNull(),
        graph: jsonb('graph').notNull(),
        library: jsonb('library').notNull(),
        run: jsonb('run').notNull(),
        status: text('status').notNull(),
        version: integer('version').notNull(),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
        finishedAt: instant('finished_at'),
    },
    (table) => [
        uniqueIndex('tickets_project_number_unique').on(table.projectId, table.number),
        index('tickets_workspace_project_index').on(table.workspaceId, table.projectId),
    ],
);

/**
 * The workers' jobs. `payload` is what the worker gets when it claims one; `log` keeps the
 * last lines it reported, with secret values masked by the worker.
 */
export const jobs = pgTable(
    'jobs',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        ticketId: uuid('ticket_id').notNull(),
        workerId: uuid('worker_id').notNull(),
        runId: uuid('run_id').notNull(),
        payload: jsonb('payload').notNull(),
        state: text('state').notNull(),
        statusLine: text('status_line'),
        log: text('log').notNull(),
        question: jsonb('question'),
        answer: jsonb('answer'),
        sessionId: text('session_id'),
        createdAt: instant('created_at').notNull(),
        claimedAt: instant('claimed_at'),
        heartbeatAt: instant('heartbeat_at'),
        finishedAt: instant('finished_at'),
    },
    (table) => [
        index('jobs_worker_state_index').on(table.workerId, table.state, table.createdAt),
        index('jobs_ticket_index').on(table.ticketId),
        index('jobs_state_heartbeat_index').on(table.state, table.heartbeatAt),
    ],
);

/** The Inbox: questions and stuck tickets. `content` is what an item shows, fixed when it opens. */
export const inboxItems = pgTable(
    'inbox_items',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        projectId: uuid('project_id').notNull(),
        ticketId: uuid('ticket_id').notNull(),
        runId: uuid('run_id'),
        jobId: uuid('job_id'),
        type: text('type').notNull(),
        state: text('state').notNull(),
        content: jsonb('content').notNull(),
        createdAt: instant('created_at').notNull(),
        resolvedAt: instant('resolved_at'),
        resolvedBy: uuid('resolved_by'),
        resolvedByName: text('resolved_by_name'),
        resolution: jsonb('resolution'),
    },
    (table) => [
        index('inbox_items_workspace_state_index').on(table.workspaceId, table.state),
        index('inbox_items_ticket_index').on(table.ticketId),
    ],
);
