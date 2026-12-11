import type {
    AgentCheck,
    AgentRule,
    BlockInput,
    Milestone,
    HttpOutput,
    McpOutput,
    ScriptOutput,
    SkillFile,
    SkillSource,
} from '@landed/contracts';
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

// The library context's tables only. No foreign key to workspace's workspaces: a context never
// reads another's tables, so an agent's, skill's or block's workspace is trusted as given. Every instant
// is stored with its time zone and to the millisecond. Short lists are kept as JSON arrays.

const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const stringList = (name: string) => jsonb(name).$type<string[]>().notNull();

/** A workspace's agents. */
export const agents = pgTable(
    'agents',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        name: text('name').notNull(),
        description: text('description').notNull(),
        /** `opus`, `sonnet` or `haiku`. */
        model: text('model').notNull(),
        instructions: text('instructions').notNull(),
        /** `read` or `edit`. */
        filesAccess: text('files_access').notNull(),
        commands: stringList('commands'),
        /** `off`, `any` or `sites`. */
        internet: text('internet').notNull(),
        sites: stringList('sites'),
        subAgents: boolean('sub_agents').notNull(),
        tools: stringList('tools'),
        skillIds: stringList('skill_ids'),
        useRepositorySkills: boolean('use_repository_skills').notNull(),
        /** Null for no limit. */
        maxTurns: integer('max_turns'),
        /** The spend limit in US cents; null for no limit. */
        maxSpendCents: integer('max_spend_cents'),
        /** The time limit in minutes, kept by the worker; null for no limit. */
        maxMinutes: integer('max_minutes'),
        milestones: jsonb('milestones').$type<Milestone[]>().notNull().default([]),
        rules: jsonb('rules').$type<AgentRule[]>().notNull().default([]),
        checks: jsonb('checks').$type<AgentCheck[]>().notNull().default([]),
        checkTries: integer('check_tries').notNull().default(2),
        /** The Landed agent it was copied from; null for one made from blank. */
        template: text('template'),
        version: integer('version').notNull(),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
    },
    (table) => [index('agents_workspace_id_idx').on(table.workspaceId)],
);

/** A workspace's skills; a folder name is unique in its workspace. */
export const skills = pgTable(
    'skills',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        name: text('name').notNull(),
        folderName: text('folder_name').notNull(),
        description: text('description').notNull(),
        /** `auto` or `explicit`. */
        invocation: text('invocation').notNull(),
        /** SKILL.md's body, without its frontmatter. */
        body: text('body').notNull(),
        files: jsonb('files').$type<SkillFile[]>().notNull(),
        /** The repository folder a linked skill is read from; null for a workspace skill. */
        source: jsonb('source').$type<SkillSource>(),
        version: integer('version').notNull(),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
    },
    (table) => [
        uniqueIndex('skills_workspace_id_folder_name_unique').on(
            table.workspaceId,
            table.folderName,
        ),
    ],
);

/**
 * A workspace's blocks. What a kind sets (an HTTP block's request, a script block's script) is
 * kept as JSON in `config`, the inputs and outputs too; secrets are only named there.
 */
export const blocks = pgTable(
    'blocks',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        name: text('name').notNull(),
        description: text('description').notNull(),
        /** `http`, `script`, `mcp` or `subpipeline`. */
        kind: text('kind').notNull(),
        inputs: jsonb('inputs').$type<BlockInput[]>().notNull(),
        /** The outputs a person added; the built-in `failed` one is not stored. */
        outputs: jsonb('outputs').$type<(HttpOutput | ScriptOutput | McpOutput)[]>().notNull(),
        /**
         * An HTTP block's request, a script block's script, an MCP block's server, tool and time
         * limit, or a sub-pipeline's map and time limit as a tool.
         */
        config: jsonb('config').$type<unknown>().notNull(),
        usableAsTool: boolean('usable_as_tool').notNull(),
        version: integer('version').notNull(),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
    },
    (table) => [index('blocks_workspace_id_idx').on(table.workspaceId)],
);

/**
 * Every saved version of an agent, a skill or a block: the item as it was saved (its view),
 * who saved it and when. Kept when the item is deleted, so a ticket's version stays readable.
 */
export const libraryVersions = pgTable(
    'library_versions',
    {
        /** `agent`, `skill` or `block`. */
        itemKind: text('item_kind').notNull(),
        itemId: uuid('item_id').notNull(),
        workspaceId: uuid('workspace_id').notNull(),
        version: integer('version').notNull(),
        snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull(),
        savedBy: uuid('saved_by').notNull(),
        /** Their name when they saved it. */
        savedByName: text('saved_by_name'),
        savedAt: instant('saved_at').notNull(),
    },
    (table) => [
        uniqueIndex('library_versions_item_version_unique').on(
            table.itemKind,
            table.itemId,
            table.version,
        ),
    ],
);
