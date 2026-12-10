import { sql } from 'drizzle-orm';
import { integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

// The project context's tables only. No foreign key to workspace's workspaces or worker's
// workers: a context never reads another's tables, so a project's workspace is trusted as
// given, and its worker is checked through worker's public API when it is set. A project whose
// worker was deleted keeps the id; it reads as needing a worker. Every instant is stored with
// its time zone and to the millisecond.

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
        workerId: uuid('worker_id').notNull(),
        /**
         * Its repositories on the worker, `[{ key, name, folder, mainBranch, primary }]`;
         * checked by the contract when read.
         */
        repositories: jsonb('repositories')
            .notNull()
            .default(sql`'[]'::jsonb`),
        description: text('description').notNull(),
        /** The kinds of ticket it has, `[{ name, color }]`; checked by the contract when read. */
        ticketTypes: jsonb('ticket_types')
            .notNull()
            .default(
                sql`'[{"name":"Feature","color":"blue"},{"name":"Bug","color":"red"},{"name":"Chore","color":"gray"}]'::jsonb`,
            ),
        version: integer('version').notNull(),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
    },
    (table) => [uniqueIndex('projects_workspace_id_key_unique').on(table.workspaceId, table.key)],
);
