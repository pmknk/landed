import { sql } from 'drizzle-orm';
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
 * Tickets. A draft has an empty `graph` and `library` until a person starts it; then they are
 * the pipeline and the library items it started with;
 * `run` is the engine's whole state (where it is, its loops, every run of a block), checked by
 * the contract's schema when it is read. `status` repeats `run.status` for the lists.
 */
export const tickets = pgTable(
    'tickets',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        projectId: uuid('project_id').notNull(),
        /** `pipeline`, `task`, or `child` (a sub-pipeline an agent called; never listed). */
        kind: text('kind').notNull().default('pipeline'),
        /** Child runs: the job that called them, and its ticket's key and branch. */
        parent: jsonb('parent'),
        projectKey: text('project_key').notNull(),
        number: integer('number').notNull(),
        title: text('title').notNull(),
        description: text('description').notNull(),
        /** One of the project's ticket types, or null. */
        ticketType: text('ticket_type'),
        labels: jsonb('labels')
            .notNull()
            .default(sql`'[]'::jsonb`),
        createdBy: uuid('created_by').notNull(),
        createdByName: text('created_by_name').notNull(),
        /**
         * The worker it is pinned to: the one that claimed its first job that needed a
         * repository; null until then.
         */
        workerId: uuid('worker_id'),
        /**
         * The workspace's repositories as they were when it started, `[{ key, name,
         * mainBranch, remoteUrl }]`; empty for a child run of a test run in a temporary folder.
         */
        repositories: jsonb('repositories')
            .notNull()
            .default(sql`'[]'::jsonb`),
        /** The project's default repositories when it started, by key, the primary first. */
        defaultRepos: jsonb('default_repos')
            .notNull()
            .default(sql`'[]'::jsonb`),
        /** Its chosen repositories (`@Ticket.repos`), by key, the primary first. */
        repos: jsonb('repos')
            .notNull()
            .default(sql`'[]'::jsonb`),
        pipelineVersion: integer('pipeline_version').notNull(),
        graph: jsonb('graph').notNull(),
        library: jsonb('library').notNull(),
        run: jsonb('run').notNull(),
        /** Its max spend in US cents, checked before each new job; null for none. */
        budgetCents: integer('budget_cents'),
        /** Its earlier runs, when it was started again: each one's state, oldest first. */
        earlierRuns: jsonb('earlier_runs')
            .notNull()
            .default(sql`'[]'::jsonb`),
        status: text('status').notNull(),
        version: integer('version').notNull(),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
        /** When its current run started; null for a draft (and for rows from before drafts). */
        startedAt: instant('started_at'),
        finishedAt: instant('finished_at'),
        /**
         * While it waits at a Wait block: when Landed looks at it next (a CI poll, or the time
         * out), and the webhook token it waits on a call to. Both repeat `run`, for the wait
         * scheduler and the webhook; null otherwise.
         */
        wakeAt: instant('wake_at'),
        waitHook: text('wait_hook'),
    },
    (table) => [
        index('tickets_wake_at_index')
            .on(table.wakeAt)
            .where(sql`${table.wakeAt} is not null`),
        index('tickets_wait_hook_index')
            .on(table.waitHook)
            .where(sql`${table.waitHook} is not null`),
        uniqueIndex('tickets_project_number_unique')
            .on(table.projectId, table.number)
            .where(sql`${table.kind} <> 'child'`),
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
        /** The worker it is for or was claimed by; null while any worker with `needs` may. */
        workerId: uuid('worker_id'),
        runId: uuid('run_id').notNull(),
        /** What a worker needs to claim it: `{ repos, secrets, github }` (job.schema.ts). */
        needs: jsonb('needs')
            .notNull()
            .default(sql`'{"repos":[],"secrets":[],"github":null}'::jsonb`),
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
        index('jobs_workspace_state_index').on(table.workspaceId, table.state, table.createdAt),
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

/**
 * Test runs: a job that is not part of a ticket (a block, an agent, a skill's pick test, an MCP
 * server's tool list), on the worker a person picked. `request` is what was asked; `result` what
 * the job finished or failed with. Its job lives in `jobs`, under the test run's id.
 */
export const testRuns = pgTable(
    'test_runs',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        createdBy: uuid('created_by').notNull(),
        kind: text('kind').notNull(),
        workerId: uuid('worker_id').notNull(),
        projectId: uuid('project_id'),
        jobId: uuid('job_id').notNull(),
        request: jsonb('request').notNull(),
        state: text('state').notNull(),
        result: jsonb('result'),
        createdAt: instant('created_at').notNull(),
        startedAt: instant('started_at'),
        finishedAt: instant('finished_at'),
    },
    (table) => [index('test_runs_workspace_index').on(table.workspaceId, table.createdAt)],
);
