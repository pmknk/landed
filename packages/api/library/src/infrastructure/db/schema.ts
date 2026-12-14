import type {
    AgentCheck,
    AgentRule,
    BlockInput,
    Milestone,
    HttpOutput,
    McpOutput,
    ScriptOutput,
    SkillFile,
    TestEnvironment,
    SkillIndexFile,
    InstructionRef,
    AgentMcpServer,
    McpEnvVar,
    HttpHeader,
    McpServerTool,
    SkillRef,
    SkippedFile,
} from '@landed/contracts';
import {
    boolean,
    customType,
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

// The library context's tables only. No foreign key to workspace's workspaces: a context never
// reads another's tables, so an agent's, skill's or block's workspace is trusted as given. Every instant
// is stored with its time zone and to the millisecond. Short lists are kept as JSON arrays.

const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const stringList = (name: string) => jsonb(name).$type<string[]>().notNull();
/** Bytes, as Postgres's `bytea`. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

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
        /** `listed` (only `commands`) or `all` (every command; `commands` kept, unused). */
        commandsMode: text('commands_mode').notNull().default('listed'),
        /** While `commands_mode` is `all`: who turned it on (their name then), and when. */
        commandsAllowedBy: text('commands_allowed_by'),
        commandsAllowedAt: instant('commands_allowed_at'),
        /** `off`, `any` or `sites`. */
        internet: text('internet').notNull(),
        sites: stringList('sites'),
        subAgents: boolean('sub_agents').notNull(),
        tools: stringList('tools'),
        /** Its skills: `{kind:'landed', skillId}` or `{kind:'repo', repositoryId, folder}`. */
        skills: jsonb('skills').$type<SkillRef[]>().notNull().default([]),
        useRepositorySkills: boolean('use_repository_skills').notNull(),
        /** Its instructions: `{kind:'landed', instructionId}` or `{kind:'repo', repositoryId, name}`. */
        instructionRefs: jsonb('instruction_refs').$type<InstructionRef[]>().notNull().default([]),
        /** Its MCP servers: `{serverId, mode, tools}`. */
        mcpServers: jsonb('mcp_servers').$type<AgentMcpServer[]>().notNull().default([]),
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
        /** Front matter lines besides name, description and invocation, as YAML text. */
        extraFrontmatter: text('extra_frontmatter').notNull().default(''),
        files: jsonb('files').$type<SkillFile[]>().notNull(),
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

/** A workspace's instructions; a name is unique in its workspace. */
export const instructions = pgTable(
    'instructions',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        name: text('name').notNull(),
        /** Its Markdown text. */
        body: text('body').notNull(),
        version: integer('version').notNull(),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
    },
    (table) => [
        uniqueIndex('instructions_workspace_id_name_unique').on(table.workspaceId, table.name),
    ],
);

/** A workspace's MCP servers; a name is unique in its workspace. */
export const mcpServers = pgTable(
    'mcp_servers',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        name: text('name').notNull(),
        description: text('description').notNull(),
        /** `stdio` or `http`. */
        transport: text('transport').notNull(),
        command: text('command').notNull(),
        args: stringList('args'),
        url: text('url').notNull(),
        /** Env variables; a value is text or `{secret, prefix}` (a worker secret by name). */
        env: jsonb('env').$type<McpEnvVar[]>().notNull(),
        headers: jsonb('headers').$type<HttpHeader[]>().notNull(),
        /** Tools the person marked as read-only. */
        readOnlyTools: stringList('read_only_tools'),
        /** The template it was made from (`jira`); null for a custom server. */
        templateId: text('template_id'),
        /** What its last successful "Test connection" listed; null before one. */
        tools: jsonb('tools').$type<McpServerTool[]>(),
        toolsCheckedAt: instant('tools_checked_at'),
        /** Why its last "Test connection" failed; null when it worked. */
        toolsError: text('tools_error'),
        toolsErrorAt: instant('tools_error_at'),
        version: integer('version').notNull(),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
    },
    (table) => [
        uniqueIndex('mcp_servers_workspace_id_name_unique').on(table.workspaceId, table.name),
    ],
);

/**
 * MCP servers from workers: one row per name in a workspace, whether agents may use it (who
 * turned it on, and when), and the tools a worker last listed. Never a command, URL, env value
 * or header: those stay in the worker machine's Claude Code config.
 */
export const workerMcpServers = pgTable(
    'worker_mcp_servers',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        name: text('name').notNull(),
        enabledAt: instant('enabled_at'),
        enabledBy: uuid('enabled_by'),
        tools: jsonb('tools').$type<McpServerTool[]>(),
        toolsCheckedAt: instant('tools_checked_at'),
        toolsError: text('tools_error'),
        toolsErrorAt: instant('tools_error_at'),
        /** When a person last asked a worker to list its tools. */
        listRequestedAt: instant('list_requested_at'),
        lastSeenAt: instant('last_seen_at').notNull(),
        createdAt: instant('created_at').notNull(),
    },
    (table) => [
        uniqueIndex('worker_mcp_servers_workspace_id_name_unique').on(
            table.workspaceId,
            table.name,
        ),
    ],
);

/** Which worker has which server from workers, in which scope (`user`, `repo:<key>`). */
export const workerMcpServerHosts = pgTable(
    'worker_mcp_server_hosts',
    {
        serverId: uuid('server_id').notNull(),
        workspaceId: uuid('workspace_id').notNull(),
        workerId: uuid('worker_id').notNull(),
        scope: text('scope').notNull(),
        transport: text('transport').notNull(),
        seenAt: instant('seen_at').notNull(),
        /** When this worker last checked it (listed its tools, or failed to). */
        listedAt: instant('listed_at'),
        /** Its last check here: `connected`, `needsSignIn`, `failed`, `unchecked`. */
        status: text('status').notNull().default('unchecked'),
        /** A short reason for `failed` and `needsSignIn`; never a definition's text. */
        statusReason: text('status_reason'),
        /** A browser sign-in (OAuth) server: whether Claude Code there has one stored. */
        signIn: text('sign_in'),
        /** Who said `status`: `claudeCode` (`claude mcp list` there) or `landed` (own check). */
        statusSource: text('status_source'),
        /** The tool names a real run on this worker saw for it (`system/init`); null before. */
        runTools: jsonb('run_tools').$type<string[]>(),
        runToolsAt: instant('run_tools_at'),
        /** How many tools it listed (`connected`). */
        toolCount: integer('tool_count'),
        /**
         * The tools THIS worker's definition listed at its last check (workers may run
         * different versions of a server of one name); null before one.
         */
        tools: jsonb('tools').$type<McpServerTool[]>(),
        /** A library template that reaches the same service with an API token. */
        suggestedTemplate: text('suggested_template'),
    },
    (table) => [
        primaryKey({ columns: [table.serverId, table.workerId, table.scope] }),
        index('worker_mcp_server_hosts_worker_id_idx').on(table.workerId),
    ],
);

/** Each worker's last report of its Claude Code MCP config, and a person's ask for a new one. */
export const workerMcpScans = pgTable('worker_mcp_scans', {
    workerId: uuid('worker_id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    reportedAt: instant('reported_at'),
    rescanRequestedAt: instant('rescan_requested_at'),
});

/**
 * The bytes of the binary files of a workspace's skills, by their SHA-256: a file's `blob`
 * names them, so versions and copies share them.
 */
export const skillBlobs = pgTable(
    'skill_blobs',
    {
        workspaceId: uuid('workspace_id').notNull(),
        sha256: text('sha256').notNull(),
        size: integer('size').notNull(),
        content: bytea('content').notNull(),
        createdAt: instant('created_at').notNull(),
    },
    (table) => [primaryKey({ columns: [table.workspaceId, table.sha256] })],
);

/**
 * The index of a workspace's Repo skills: each `.claude/skills/<folder>/` on a repository's
 * main branch as its last scan read it. Metadata only: the files' content stays in the
 * repository.
 */
export const repoSkills = pgTable(
    'repo_skills',
    {
        workspaceId: uuid('workspace_id').notNull(),
        repositoryId: uuid('repository_id').notNull(),
        folder: text('folder').notNull(),
        name: text('name').notNull(),
        description: text('description').notNull(),
        /** `auto` or `explicit`. */
        invocation: text('invocation').notNull(),
        files: jsonb('files').$type<SkillIndexFile[]>().notNull(),
        skipped: jsonb('skipped').$type<SkippedFile[]>().notNull().default([]),
        /** The last commit on the main branch that changed the folder. */
        commit: text('commit').notNull(),
        /** Set when SKILL.md says `kind: test-environment`: the environment it describes. */
        environment: jsonb('environment').$type<TestEnvironment>(),
        scannedAt: instant('scanned_at').notNull(),
    },
    (table) => [primaryKey({ columns: [table.workspaceId, table.repositoryId, table.folder] })],
);

/**
 * The index of a workspace's Global skills: each `~/.claude/skills/<folder>/` on a worker's
 * machine that opted in, as its last scan read it. Metadata only.
 */
export const globalSkills = pgTable(
    'global_skills',
    {
        workspaceId: uuid('workspace_id').notNull(),
        workerId: uuid('worker_id').notNull(),
        folder: text('folder').notNull(),
        name: text('name').notNull(),
        description: text('description').notNull(),
        invocation: text('invocation').notNull(),
        files: jsonb('files').$type<SkillIndexFile[]>().notNull(),
        skipped: jsonb('skipped').$type<SkippedFile[]>().notNull().default([]),
        /** Set when SKILL.md says `kind: test-environment`: the environment it describes. */
        environment: jsonb('environment').$type<TestEnvironment>(),
        scannedAt: instant('scanned_at').notNull(),
    },
    (table) => [primaryKey({ columns: [table.workspaceId, table.workerId, table.folder] })],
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

/**
 * The changes Landed made to items in repositories through their branches: one row per item
 * (`kind`, `name`) of a repository, the last write's branch, what it does, its pull request and
 * that pull request's state as last read. Only Landed's own `landed/*` branches.
 */
export const repoChanges = pgTable(
    'repo_changes',
    {
        workspaceId: uuid('workspace_id').notNull(),
        repositoryId: uuid('repository_id').notNull(),
        /** `skill`, `agent` or `instruction`. */
        kind: text('kind').notNull(),
        /** The skill's folder, the agent file's name, or the instruction's (`CLAUDE.md`). */
        name: text('name').notNull(),
        branch: text('branch').notNull(),
        /** `put` (the item is written) or `remove`. */
        op: text('op').notNull(),
        /** `pushed`, `open`, `merged` or `closed`. */
        state: text('state').notNull(),
        prUrl: text('pr_url'),
        prNumber: integer('pr_number'),
        /** The worker that wrote it: its folder of the repository has the branch. */
        workerId: uuid('worker_id').notNull(),
        commit: text('commit').notNull(),
        title: text('title').notNull(),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
    },
    (table) => [
        primaryKey({
            columns: [table.workspaceId, table.repositoryId, table.kind, table.name],
        }),
    ],
);

/**
 * Agents and instruction files indexed from repositories' main branches and opted-in machines'
 * `~/.claude`: what the last scan of the place read, replaced as a whole on every scan.
 */
export const indexedItems = pgTable(
    'indexed_items',
    {
        workspaceId: uuid('workspace_id').notNull(),
        /** `repo` or `global`. */
        location: text('location').notNull(),
        /** The repository's id or the worker's. */
        placeId: uuid('place_id').notNull(),
        /** `agent` or `instruction`. */
        kind: text('kind').notNull(),
        /** The agent file's name (`reviewer`), or the instruction's (`CLAUDE.md`, `testing`). */
        name: text('name').notNull(),
        content: text('content').notNull(),
        skipped: text('skipped'),
        commit: text('commit'),
        scannedAt: instant('scanned_at').notNull(),
    },
    (table) => [
        primaryKey({
            columns: [table.workspaceId, table.location, table.placeId, table.kind, table.name],
        }),
    ],
);

/**
 * A workspace's memories. A name is unique in its scope (`scope_key`: `workspace`,
 * `project:<id>`, `repository:<key>`). People's names are kept as they were then.
 */
export const memories = pgTable(
    'memories',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        name: text('name').notNull(),
        description: text('description').notNull(),
        /** Its Markdown text. */
        body: text('body').notNull(),
        /** `workspace`, `project` or `repository`. */
        scopeKind: text('scope_kind').notNull(),
        scopeProjectId: uuid('scope_project_id'),
        scopeRepositoryKey: text('scope_repository_key'),
        scopeKey: text('scope_key').notNull(),
        /** `approved`, `draft` or `outdated`. */
        status: text('status').notNull(),
        sourcePersonId: uuid('source_person_id'),
        sourcePersonName: text('source_person_name'),
        sourceAgentName: text('source_agent_name'),
        sourceNodeTitle: text('source_node_title'),
        sourceTicketId: uuid('source_ticket_id'),
        sourceTicketKey: text('source_ticket_key'),
        sourceProjectId: uuid('source_project_id'),
        sourceRun: integer('source_run'),
        approvedById: uuid('approved_by_id'),
        approvedByName: text('approved_by_name'),
        approvedAt: instant('approved_at'),
        updatedById: uuid('updated_by_id'),
        updatedByName: text('updated_by_name'),
        version: integer('version').notNull(),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
    },
    (table) => [
        uniqueIndex('memories_workspace_id_scope_key_name_unique').on(
            table.workspaceId,
            table.scopeKey,
            table.name,
        ),
        index('memories_source_ticket_id_idx').on(table.sourceTicketId),
    ],
);

/** Which job had which memory, and how: pinned, "Always reads" or opened. One row per job. */
export const memoryUses = pgTable(
    'memory_uses',
    {
        workspaceId: uuid('workspace_id').notNull(),
        memoryId: uuid('memory_id')
            .notNull()
            .references(() => memories.id, { onDelete: 'cascade' }),
        jobId: uuid('job_id').notNull(),
        /** `pinned`, `alwaysReads` or `opened`. */
        how: text('how').notNull(),
        ticketId: uuid('ticket_id'),
        ticketKey: text('ticket_key'),
        projectId: uuid('project_id'),
        agentName: text('agent_name'),
        nodeTitle: text('node_title'),
        run: integer('run'),
        at: instant('at').notNull(),
    },
    (table) => [
        primaryKey({ columns: [table.memoryId, table.jobId] }),
        index('memory_uses_ticket_id_idx').on(table.ticketId),
    ],
);

/** The memories pinned on a ticket: its agents get them in full. */
export const memoryPins = pgTable(
    'memory_pins',
    {
        workspaceId: uuid('workspace_id').notNull(),
        ticketId: uuid('ticket_id').notNull(),
        memoryId: uuid('memory_id')
            .notNull()
            .references(() => memories.id, { onDelete: 'cascade' }),
        position: integer('position').notNull(),
        pinnedAt: instant('pinned_at').notNull(),
    },
    (table) => [primaryKey({ columns: [table.ticketId, table.memoryId] })],
);
