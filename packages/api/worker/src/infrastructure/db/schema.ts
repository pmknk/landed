import { sql } from 'drizzle-orm';
import {
    boolean,
    index,
    jsonb,
    pgTable,
    text,
    timestamp,
    uniqueIndex,
    uuid,
} from 'drizzle-orm/pg-core';

// The worker context's tables only. No foreign key to workspace's workspaces: a context never
// reads another's tables, so a worker's workspace is trusted as given. Every instant is stored
// with its time zone and to the millisecond.

const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

/** A workspace's workers; only the hash of a worker's token is stored. */
export const workers = pgTable(
    'workers',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        name: text('name').notNull(),
        /** The SHA-256 of the worker's current token, in hex. */
        tokenHash: text('token_hash').notNull(),
        createdAt: instant('created_at').notNull(),
        /** The last hello or heartbeat; null until the first hello. */
        lastSeenAt: instant('last_seen_at'),
        /** The host the last hello told; all three null until the first hello. */
        hostname: text('hostname'),
        os: text('os'),
        version: text('version'),
        /** The names of its secrets as it last told (never a value), `["JIRA_TOKEN"]`. */
        secretNames: jsonb('secret_names')
            .notNull()
            .default(sql`'[]'::jsonb`),
        /** Whether `gh` was signed in to GitHub on it, as it last told. */
        githubCli: boolean('github_cli').notNull().default(false),
        /** Whether it was started with `--allow-terminal`, as it last told. */
        allowTerminal: boolean('allow_terminal').notNull().default(false),
        /** Who added it; null for a worker added before this was kept. */
        createdBy: uuid('created_by'),
        /** Whether Landed indexes this machine's `~/.claude/skills`; off until turned on. */
        showGlobalSkills: boolean('show_global_skills').notNull().default(false),
    },
    (table) => [
        uniqueIndex('workers_token_hash_unique').on(table.tokenHash),
        index('workers_workspace_id_created_at_idx').on(table.workspaceId, table.createdAt),
    ],
);

/**
 * Terminal sessions on workers: metadata only (who, worker, folder, kind, started/ended). The
 * terminal's bytes never reach the database or a log.
 */
export const terminalSessions = pgTable(
    'terminal_sessions',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        workerId: uuid('worker_id').notNull(),
        /** The person who opened it: only they attach to it. */
        userId: uuid('user_id').notNull(),
        /** `claude`, `shell` or `resume`. */
        start: text('start').notNull(),
        /** What runs, as the worker told: `claude`, `zsh`, `claude --resume`. */
        label: text('label').notNull(),
        /** The folder as the worker told it, `~` for home. */
        folder: text('folder').notNull(),
        branch: text('branch'),
        ticketKey: text('ticket_key'),
        startedAt: instant('started_at').notNull(),
        endedAt: instant('ended_at'),
    },
    (table) => [
        index('terminal_sessions_worker_open_idx')
            .on(table.workerId, table.userId)
            .where(sql`${table.endedAt} is null`),
    ],
);
