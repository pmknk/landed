import { sql } from 'drizzle-orm';
import {
    boolean,
    index,
    integer,
    jsonb,
    primaryKey,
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
        /** How its `claude` signs in: `apiKey`, `subscription` or `unknown`, as it last told. */
        claudeAuth: text('claude_auth').notNull().default('unknown'),
        /** Who added it; null for a worker added before this was kept. */
        createdBy: uuid('created_by'),
        /** Whether Landed indexes this machine's `~/.claude/skills`; off until turned on. */
        showGlobalSkills: boolean('show_global_skills').notNull().default(false),
        /**
         * What the worker last found for pages (`WorkerPageFolders` without `syncedAt`): the
         * folders its owner allowed with `--pages-dir` and their page folders, and the
         * repositories' `.landed/pages/` folders. Null until it first told.
         */
        pageFolders: jsonb('page_folders'),
        pageFoldersAt: instant('page_folders_at'),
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

/**
 * Pages: a team's own HTML shown in a sandboxed frame. The source (a repository folder, a
 * worker's allowed folder, or Landed) is kept apart from where the page shows (placements).
 */
export const pages = pgTable(
    'pages',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        /** `repository`, `workerFolder` or `landed`. */
        sourceKind: text('source_kind').notNull(),
        /** The worker that sends its copies; null for a page made in Landed. */
        workerId: uuid('worker_id'),
        /** A worker folder's allowed folder, as the worker tells it. */
        sourceDir: text('source_dir'),
        repositoryId: uuid('repository_id'),
        repositoryKey: text('repository_key'),
        /** The page's folder in the allowed folder or under `.landed/pages/`. */
        folder: text('folder'),
        title: text('title').notNull(),
        description: text('description').notNull().default(''),
        icon: text('icon').notNull().default('layout'),
        onWorker: boolean('on_worker').notNull().default(false),
        projectIds: jsonb('project_ids')
            .notNull()
            .default(sql`'[]'::jsonb`),
        onWorkspace: boolean('on_workspace').notNull().default(false),
        navLabel: text('nav_label'),
        navIcon: text('nav_icon'),
        approvedVersion: integer('approved_version'),
        latestVersion: integer('latest_version'),
        /** The hash of the files of the newest copy, to ask only for changed ones. */
        syncedHash: text('synced_hash'),
        lastSyncedAt: instant('last_synced_at'),
        syncError: text('sync_error'),
        createdBy: uuid('created_by'),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
    },
    (table) => [index('pages_workspace_id_idx').on(table.workspaceId)],
);

/** Every version of a page: its manifest and files (text, images in base64), at most 2 MB. */
export const pageVersions = pgTable(
    'page_versions',
    {
        pageId: uuid('page_id')
            .notNull()
            .references(() => pages.id, { onDelete: 'cascade' }),
        number: integer('number').notNull(),
        manifest: jsonb('manifest').notNull(),
        /** `page.json` as written; null without one. */
        pageJson: text('page_json'),
        /** `[{ path, encoding, content }]`. */
        files: jsonb('files').notNull(),
        size: integer('size').notNull(),
        hash: text('hash').notNull(),
        /** `pending`, `approved`, `rejected` or `superseded`. */
        status: text('status').notNull(),
        submittedBy: uuid('submitted_by'),
        decidedBy: uuid('decided_by'),
        decidedAt: instant('decided_at'),
        reason: text('reason'),
        createdAt: instant('created_at').notNull(),
    },
    (table) => [primaryKey({ columns: [table.pageId, table.number] })],
);
