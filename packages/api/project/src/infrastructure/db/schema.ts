import { sql } from 'drizzle-orm';
import {
    boolean,
    integer,
    jsonb,
    pgTable,
    text,
    timestamp,
    uniqueIndex,
    uuid,
} from 'drizzle-orm/pg-core';

// The project context's tables only: projects and the workspace's repositories. No foreign key
// to workspace's workspaces or worker's workers: a context never reads another's tables, so a
// workspace is trusted as given, and a repository location's worker is checked through
// worker's public API when it is set. A deleted worker's locations stay; no job goes there.
// Every instant is stored with its time zone and to the millisecond.

const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

/** A workspace's projects; a key is unique in its workspace. */
export const projects = pgTable(
    'projects',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        name: text('name').notNull(),
        /** The start of the project's ticket ids, e.g. `PAY`. */
        key: text('key').notNull(),
        /** Its default repositories, workspace repository ids in order (the first primary). */
        repositoryIds: jsonb('repository_ids')
            .notNull()
            .default(sql`'[]'::jsonb`),
        description: text('description').notNull(),
        /** The kinds of ticket it has, `[{ name, color }]`; checked by the contract when read. */
        ticketTypes: jsonb('ticket_types')
            .notNull()
            .default(
                sql`'[{"name":"Feature","color":"blue"},{"name":"Bug","color":"red"},{"name":"Chore","color":"gray"}]'::jsonb`,
            ),
        /** "Max spend per ticket" in US cents; null (the default) for no cap. */
        maxSpendPerTicketCents: integer('max_spend_per_ticket_cents'),
        /** "Agent memories": `needApproval` (the default) or `saveDirectly`. */
        agentMemories: text('agent_memories').notNull().default('needApproval'),
        version: integer('version').notNull(),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
    },
    (table) => [uniqueIndex('projects_workspace_id_key_unique').on(table.workspaceId, table.key)],
);

/**
 * A workspace's repositories; a key is unique in its workspace. `locations` is
 * `[{ workerId, folder }]`, at most one per worker; checked by the contract when read.
 */
export const repositories = pgTable(
    'repositories',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        key: text('key').notNull(),
        name: text('name').notNull(),
        mainBranch: text('main_branch').notNull(),
        remoteUrl: text('remote_url'),
        locations: jsonb('locations')
            .notNull()
            .default(sql`'[]'::jsonb`),
        /** "Use the repository's .mcp.json" for its own agents; off by default. */
        useMcpJson: boolean('use_mcp_json').notNull().default(false),
        version: integer('version').notNull(),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
    },
    (table) => [
        uniqueIndex('repositories_workspace_id_key_unique').on(table.workspaceId, table.key),
    ],
);
