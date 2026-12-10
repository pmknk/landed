import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// The pipeline context's tables only. No foreign key to project's projects: a context never
// reads another's tables, so a pipeline's project is checked through project's public API when
// it is read or saved. A deleted project's pipeline stays, and is no longer read or counted.
// Every instant is stored with its time zone and to the millisecond.

const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

/**
 * Each project's saved pipeline. `graph` is the map as the contract's `PipelineGraph`, checked
 * by its schema and rules before it is written and parsed again when it is read.
 */
export const pipelines = pgTable(
    'pipelines',
    {
        projectId: uuid('project_id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        graph: jsonb('graph').notNull(),
        version: integer('version').notNull(),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
    },
    (table) => [index('pipelines_workspace_id_index').on(table.workspaceId)],
);

/**
 * The webhooks of Wait blocks: the token in a block's URL, the secret its calls are signed
 * with (HMAC-SHA256, checked by the run context), and the project it was made for.
 */
export const waitHooks = pgTable(
    'wait_hooks',
    {
        token: text('token').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        projectId: uuid('project_id').notNull(),
        secret: text('secret').notNull(),
        createdBy: uuid('created_by').notNull(),
        createdAt: instant('created_at').notNull(),
    },
    (table) => [index('wait_hooks_project_index').on(table.workspaceId, table.projectId)],
);
