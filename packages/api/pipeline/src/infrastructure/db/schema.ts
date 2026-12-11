import { sql } from 'drizzle-orm';
import {
    boolean,
    index,
    integer,
    jsonb,
    pgTable,
    text,
    timestamp,
    uniqueIndex,
    uuid,
} from 'drizzle-orm/pg-core';

// The pipeline context's tables only. No foreign key to project's projects: a context never
// reads another's tables, so a pipeline's project is checked through project's public API when
// it is read or saved. A deleted project's pipeline stays, and is no longer read or counted.
// Every instant is stored with its time zone and to the millisecond.

const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

/**
 * The projects' pipelines, several per project, exactly one of them its default. `graph` is the
 * map as the contract's `PipelineGraph`, checked by its schema and rules before it is written
 * and parsed again when it is read; null at version 0 while it was never saved. A project's
 * pipeline from before projects had several has the project's id, named "Feature".
 */
export const pipelines = pgTable(
    'pipelines',
    {
        id: uuid('id').primaryKey(),
        projectId: uuid('project_id').notNull(),
        workspaceId: uuid('workspace_id').notNull(),
        name: text('name').notNull(),
        description: text('description').notNull().default(''),
        color: text('color').notNull().default('blue'),
        isDefault: boolean('is_default').notNull().default(false),
        graph: jsonb('graph'),
        version: integer('version').notNull(),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
    },
    (table) => [
        index('pipelines_workspace_id_index').on(table.workspaceId),
        index('pipelines_project_index').on(table.workspaceId, table.projectId),
        uniqueIndex('pipelines_one_default_per_project')
            .on(table.projectId)
            .where(sql`${table.isDefault}`),
    ],
);

/**
 * Each project's pick rules ("Which pipeline a new ticket gets"), in order, as the contract's
 * `PipelinePickRule[]`; a project without a row has none.
 */
export const pipelinePickRules = pgTable('pipeline_pick_rules', {
    projectId: uuid('project_id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    rules: jsonb('rules')
        .notNull()
        .default(sql`'[]'::jsonb`),
    version: integer('version').notNull(),
    updatedAt: instant('updated_at').notNull(),
});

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
