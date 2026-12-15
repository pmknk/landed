import { sql } from 'drizzle-orm';
import {
    bigint,
    boolean,
    doublePrecision,
    index,
    integer,
    jsonb,
    pgTable,
    primaryKey,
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
        /** `low` | `medium` | `high` | `urgent`, or null for none. */
        priority: text('priority'),
        /** What its agents wrote for people (`update_ticket` sections), oldest first. */
        agentNotes: jsonb('agent_notes')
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
        /**
         * The project's pipeline it runs (pipeline context's id) and its name then; null for
         * tasks and child runs. Tickets from before projects had several pipelines ran the
         * project's default one, whose id is the project's.
         */
        pipelineId: uuid('pipeline_id'),
        pipelineName: text('pipeline_name'),
        /** A sub-ticket: its parent ticket in the same project, by id and number. */
        parentTicketId: uuid('parent_ticket_id'),
        parentNumber: integer('parent_number'),
        /**
         * A sub-ticket an agent made (`create_sub_tickets`): the parent's run of the block that
         * made it, the block's id and title, and the branch its own starts from; null otherwise.
         */
        createdByRunId: uuid('created_by_run_id'),
        createdByNodeId: text('created_by_node_id'),
        createdByNodeTitle: text('created_by_node_title'),
        branchFrom: text('branch_from'),
        /**
         * "Pin agent versions": its steps run the agents as its run started with them; off
         * (the default, also for tickets from before), each job takes the library's agent.
         */
        pinAgents: boolean('pin_agents').notNull().default(false),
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
        /** Who started its current run (a person's name); null for a draft. */
        runStartedBy: text('run_started_by'),
        finishedAt: instant('finished_at'),
        /**
         * While it waits at a Wait block: when Landed looks at it next (a CI poll, or the time
         * out), and the webhook token it waits on a call to. Both repeat `run`, for the wait
         * scheduler and the webhook; null otherwise.
         */
        wakeAt: instant('wake_at'),
        waitHook: text('wait_hook'),
        /** The chat it was made from ("Turn into ticket", "Attach this chat"); null otherwise. */
        chatId: uuid('chat_id'),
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
        index('tickets_parent_index')
            .on(table.parentTicketId)
            .where(sql`${table.parentTicketId} is not null`),
        index('tickets_pipeline_index')
            .on(table.projectId, table.pipelineId)
            .where(sql`${table.pipelineId} is not null`),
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
        /**
         * Jobs that run `claude`, while they run: the tokens, turns, model and cost of finished
         * runs so far, as the worker last reported (`JobLiveUsage`); null before any.
         */
        liveUsage: jsonb('live_usage'),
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

/**
 * "Ask AI" conversations: each belongs to one person of a workspace, who alone reads it.
 * `cost_usd` adds up what its answers cost.
 */
export const chatConversations = pgTable(
    'chat_conversations',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        userId: uuid('user_id').notNull(),
        title: text('title').notNull(),
        workerId: uuid('worker_id').notNull(),
        costUsd: doublePrecision('cost_usd').notNull().default(0),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
        /** `askAi`, or `agent` for a chat of the Chats page. */
        kind: text('kind').notNull().default('askAi'),
        /**
         * A chat with an agent: its agent, project, spend limit, pinned memories, whether it
         * may edit, and the ticket made from it; null for Ask AI.
         */
        agentChat: jsonb('agent_chat'),
    },
    (table) => [
        index('chat_conversations_user_index').on(table.workspaceId, table.userId, table.updatedAt),
    ],
);

/**
 * The messages of a conversation: a person's, or Claude's answer with its job (`job_id`), the
 * text streamed so far, its suggestions (`ChatSuggestion[]`), cost, turns and session.
 */
export const chatMessages = pgTable(
    'chat_messages',
    {
        id: uuid('id').primaryKey(),
        conversationId: uuid('conversation_id')
            .notNull()
            .references(() => chatConversations.id, { onDelete: 'cascade' }),
        role: text('role').notNull(),
        text: text('text').notNull(),
        state: text('state').notNull(),
        statusLine: text('status_line'),
        model: text('model').notNull(),
        readCode: boolean('read_code').notNull(),
        context: jsonb('context'),
        suggestions: jsonb('suggestions')
            .notNull()
            .default(sql`'[]'::jsonb`),
        costUsd: doublePrecision('cost_usd'),
        turns: integer('turns'),
        sessionId: text('session_id'),
        newSession: boolean('new_session').notNull().default(false),
        error: text('error'),
        jobId: uuid('job_id'),
        createdAt: instant('created_at').notNull(),
        finishedAt: instant('finished_at'),
        /** An agent chat's answer: its tool steps (`ChatStep[]`). */
        steps: jsonb('steps')
            .notNull()
            .default(sql`'[]'::jsonb`),
        /** An agent chat's answer: the question it asked (`ChatQuestion`) and the answer. */
        question: jsonb('question'),
        /**
         * Ask AI proposals the API applied: what Undo needs to put each back, by suggestion
         * id. Never sent to the panel.
         */
        undo: jsonb('undo')
            .notNull()
            .default(sql`'{}'::jsonb`),
    },
    (table) => [
        index('chat_messages_conversation_index').on(table.conversationId, table.createdAt),
    ],
);

/** A person's own Ask AI settings in a workspace: "Apply small safe changes without asking". */
export const chatPersonalSettings = pgTable(
    'chat_personal_settings',
    {
        workspaceId: uuid('workspace_id').notNull(),
        userId: uuid('user_id').notNull(),
        autoApplySafe: boolean('auto_apply_safe').notNull().default(false),
        updatedAt: instant('updated_at').notNull(),
    },
    (table) => [primaryKey({ columns: [table.workspaceId, table.userId] })],
);

/** What one "Ask AI" message may take in a workspace, as an Owner or an Admin set it. */
export const chatSettings = pgTable('chat_settings', {
    workspaceId: uuid('workspace_id').primaryKey(),
    maxTurns: integer('max_turns').notNull(),
    maxBudgetUsd: doublePrecision('max_budget_usd').notNull(),
    updatedAt: instant('updated_at').notNull(),
});

/**
 * Usage: one record per job that ran `claude`, written when the job finished or failed, or (from
 * the usage it last reported, `partial`) when it ended without the worker's report: lost or
 * stopped. It is a copy of what the job was for (workspace, project, ticket, step and agent,
 * kind, worker, person) and what the worker reported (model, the four token counts, cost priced
 * from the price table, Claude Code's own cost, turns, sign-in), so the Usage page reads one
 * table. Tokens are null for records from before they were reported (the
 * backfill of 0009): unknown, not zero. `models` keeps each model's share (`ClaudeModelUsage[]`).
 */
export const usageRecords = pgTable(
    'usage_records',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        /** The job; one record per job. */
        jobId: uuid('job_id').notNull(),
        /** `ticketRun`, `testRun`, `askAi`, `helpWrite` or `other` (`UsageKind`). */
        kind: text('kind').notNull(),
        projectId: uuid('project_id'),
        /** A ticket run's ticket (a child run's top ticket); null otherwise. */
        ticketId: uuid('ticket_id'),
        /** The pipeline block's title, for a ticket run. */
        step: text('step'),
        agentName: text('agent_name'),
        workerId: uuid('worker_id'),
        /** Who started it: the ticket's creator, the tester, the person asking. */
        personId: uuid('person_id'),
        personName: text('person_name'),
        /** The model most of it went to, as Claude Code names it (or the alias asked for). */
        model: text('model'),
        inputTokens: bigint('input_tokens', { mode: 'number' }),
        outputTokens: bigint('output_tokens', { mode: 'number' }),
        cacheWriteTokens: bigint('cache_write_tokens', { mode: 'number' }),
        cacheReadTokens: bigint('cache_read_tokens', { mode: 'number' }),
        models: jsonb('models')
            .notNull()
            .default(sql`'[]'::jsonb`),
        costUsd: doublePrecision('cost_usd'),
        /** What Claude Code said it cost (`total_cost_usd`): a cross-check only. */
        claudeCodeCostUsd: doublePrecision('claude_code_cost_usd'),
        /** `table` or `claude-code` (`UsagePricing`); null for older records and no cost. */
        priced: text('priced'),
        /** Recorded from the job's last progress: the worker's report never came. */
        partial: boolean('partial').notNull().default(false),
        /** `apiKey`, `subscription` or `unknown` (`ClaudeAuthMode`); null for older records. */
        authMode: text('auth_mode'),
        turns: integer('turns'),
        startedAt: instant('started_at').notNull(),
        finishedAt: instant('finished_at').notNull(),
    },
    (table) => [
        uniqueIndex('usage_records_job_unique').on(table.jobId),
        index('usage_records_workspace_finished_index').on(table.workspaceId, table.finishedAt),
        index('usage_records_ticket_index').on(table.ticketId),
    ],
);

/**
 * Where a ticket's work lives on its worker, as the worker last reported it in a job's
 * progress: the ticket folder, the worker's home folder and each repository's worktree
 * (`[{ key, path, branch }]`). `removed_at` is set once a `removeWorktree` job removed the folder
 * (a later report clears it); `removal_test_run_id` / `removal_requested_at` are the last
 * removal asked for, by a person or by Landed's clean-up of finished tickets.
 */
export const ticketWorktrees = pgTable(
    'ticket_worktrees',
    {
        ticketId: uuid('ticket_id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        workerId: uuid('worker_id').notNull(),
        ticketDir: text('ticket_dir').notNull(),
        home: text('home').notNull(),
        repos: jsonb('repos')
            .notNull()
            .default(sql`'[]'::jsonb`),
        reportedAt: instant('reported_at').notNull(),
        removedAt: instant('removed_at'),
        removalTestRunId: uuid('removal_test_run_id'),
        removalRequestedAt: instant('removal_requested_at'),
    },
    (table) => [
        index('ticket_worktrees_present_index')
            .on(table.workspaceId)
            .where(sql`${table.removedAt} is null`),
    ],
);

/**
 * The run log of each job (contracts `run/run-log.schema.ts`): what the job started with (its
 * inputs, masked by the worker, secrets by name only, and its agent's prompt) and how much of
 * its log is kept. `cut` is set once the job reached its cap (`MAX_RUN_LOG_ENTRIES_PER_JOB` /
 * `MAX_RUN_LOG_BYTES_PER_JOB`); later entries are dropped.
 */
export const jobRunLogs = pgTable(
    'job_run_logs',
    {
        jobId: uuid('job_id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        ticketId: uuid('ticket_id').notNull(),
        runId: uuid('run_id').notNull(),
        /** `RunLogContext`; null until the worker sent it. */
        context: jsonb('context'),
        entries: integer('entries').notNull().default(0),
        bytes: integer('bytes').notNull().default(0),
        cut: boolean('cut').notNull().default(false),
        updatedAt: instant('updated_at').notNull(),
    },
    (table) => [index('job_run_logs_ticket_index').on(table.ticketId)],
);

/**
 * The entries of the jobs' run logs, in the order they came. `id` is the cursor a reader goes
 * on from (it only grows); `entry` is a `RunLogEntry`, masked by the worker.
 */
export const runLogEntries = pgTable(
    'run_log_entries',
    {
        id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
        jobId: uuid('job_id').notNull(),
        ticketId: uuid('ticket_id').notNull(),
        runId: uuid('run_id').notNull(),
        kind: text('kind').notNull(),
        entry: jsonb('entry').notNull(),
        size: integer('size').notNull(),
        at: instant('at').notNull(),
    },
    (table) => [
        index('run_log_entries_ticket_index').on(table.ticketId, table.id),
        index('run_log_entries_job_index').on(table.jobId, table.id),
    ],
);

/**
 * Conductor sessions (dynamic pipelines): one per ticket a Planner drives. The row keeps what
 * lists and the scheduler filter on; everything else (goal, mode, limits, questions, plan
 * versions, replans, steers, draft agents, the flow's moments) is `state` (`ConductorState`).
 * The Planner's turns are messages of the conversation `conversation_id` (kind `conductor`).
 */
export const conductorSessions = pgTable(
    'conductor_sessions',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        projectId: uuid('project_id').notNull(),
        ticketId: uuid('ticket_id').notNull(),
        conversationId: uuid('conversation_id').notNull(),
        workerId: uuid('worker_id').notNull(),
        userId: uuid('user_id').notNull(),
        userName: text('user_name').notNull(),
        title: text('title').notNull(),
        /** `ConductorStatus`, copied from `state` for lists and the scheduler. */
        status: text('status').notNull(),
        state: jsonb('state').notNull(),
        version: integer('version').notNull(),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
    },
    (table) => [
        index('conductor_sessions_workspace_index').on(table.workspaceId, table.updatedAt),
        uniqueIndex('conductor_sessions_ticket_index').on(table.ticketId),
        index('conductor_sessions_status_index').on(table.status),
    ],
);

/**
 * A project's ticket types that run "Dynamic (Conductor)": `types` is `ConductorTypeSettings[]`
 * (mode, limits, draft agents, tests). A ticket of such a type started from the normal UI goes
 * through the Planner.
 */
export const conductorProjectSettings = pgTable('conductor_project_settings', {
    projectId: uuid('project_id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    types: jsonb('types').notNull(),
    updatedAt: instant('updated_at').notNull(),
});
