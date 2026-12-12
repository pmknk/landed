import { z } from 'zod';
import { ProjectId } from '../project/project.schema';
import { RepositoryKey } from '../project/repository.schema';
import { TOOLS_SERVER } from './claude-command';

// Memory: what the team and its agents found out and want later runs to know. An entry is a
// name (a slug, unique in its scope), a short description Claude reads to decide whether to
// open it, and a Markdown body. Its scope is the workspace, one project or one repository (by
// key). Agents see the name and description of every approved memory in their scope at the
// start of each job, get pinned ones in full, and open others with `read_memory`. An agent
// block with "Can save memories" saves drafts (or approved entries, when its project says
// "save directly"); a person approves, edits or discards them.
//
//   GET    /api/workspaces/:workspaceId/memories                        → 200 MemoryList
//   POST   /api/workspaces/:workspaceId/memories        CreateMemoryInput → 201 Memory
//   GET    /api/workspaces/:workspaceId/memories/:memoryId              → 200 Memory
//   PUT    /api/workspaces/:workspaceId/memories/:memoryId UpdateMemoryInput → 200 Memory | 409
//   POST   /api/workspaces/:workspaceId/memories/:memoryId/status SetMemoryStatusInput → 200 Memory
//   DELETE /api/workspaces/:workspaceId/memories/:memoryId              → 204
//   GET    /api/workspaces/:workspaceId/memories/:memoryId/uses         → 200 MemoryUseList
//   GET    /api/workspaces/:workspaceId/memories/tickets/:ticketId      → 200 TicketMemory
//   PUT    /api/workspaces/:workspaceId/memories/tickets/:ticketId/pins PinTicketMemoriesInput → 200 TicketMemory
//
// Every member of the workspace may read memories and pin them on tickets; only an Owner or an
// Admin may create, edit, change the status of (approve, outdated) or delete one (`403`
// `NotAllowedToEditLibrary` for a Member), as for agents and skills. The worker reads
// and saves them for an agent job under `/api/worker-api/jobs/:jobId/memory/…` (below).

export const MemoryId = z.uuid();
export type MemoryId = z.infer<typeof MemoryId>;

/** The longest memory name. */
export const MAX_MEMORY_NAME_LENGTH = 64;
/** The longest description: Claude reads it to decide whether to open the memory. */
export const MAX_MEMORY_DESCRIPTION_LENGTH = 200;
/** The longest body, in characters. */
export const MAX_MEMORY_BODY_LENGTH = 20_000;
/** How many memories a ticket or an agent block pins. */
export const MAX_PINNED_MEMORIES = 20;

/** A memory's name: lower-case words joined by `-` (`payments-staging`). */
export const MemoryName = z
    .string()
    .trim()
    .min(1)
    .max(MAX_MEMORY_NAME_LENGTH)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export type MemoryName = z.infer<typeof MemoryName>;

/** A text as a memory name: lower case, every run of other characters one `-`. */
export function memoryNameOf(text: string): string {
    return text
        .normalize('NFKD')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, MAX_MEMORY_NAME_LENGTH)
        .replace(/-+$/, '');
}

/** Approved ones are given to agents; drafts wait for a person; outdated ones are hidden. */
export const MemoryStatus = z.enum(['approved', 'draft', 'outdated']);
export type MemoryStatus = z.infer<typeof MemoryStatus>;

export const MemoryScopeKind = z.enum(['workspace', 'project', 'repository']);
export type MemoryScopeKind = z.infer<typeof MemoryScopeKind>;

/** Who sees a memory: every agent of the workspace, of one project, or of one repository. */
export const MemoryScope = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal(MemoryScopeKind.enum.workspace) }),
    z.object({ kind: z.literal(MemoryScopeKind.enum.project), projectId: ProjectId }),
    z.object({ kind: z.literal(MemoryScopeKind.enum.repository), repositoryKey: RepositoryKey }),
]);
export type MemoryScope = z.infer<typeof MemoryScope>;

/** A scope as one text, unique per scope: `workspace`, `project:<id>`, `repository:<key>`. */
export function memoryScopeKey(scope: MemoryScope): string {
    switch (scope.kind) {
        case 'workspace':
            return 'workspace';
        case 'project':
            return `project:${scope.projectId}`;
        case 'repository':
            return `repository:${scope.repositoryKey}`;
    }
}

/** Everything a person sets on a memory. */
export const MemorySettings = z.object({
    name: MemoryName,
    description: z.string().trim().min(1).max(MAX_MEMORY_DESCRIPTION_LENGTH),
    /** Its text, in Markdown. */
    body: z.string().max(MAX_MEMORY_BODY_LENGTH),
    scope: MemoryScope,
});
export type MemorySettings = z.infer<typeof MemorySettings>;

/** Where a memory came from: a person, or an agent at work on a ticket. */
export const MemorySource = z.object({
    /** The person who wrote it; null when an agent saved it. */
    personId: z.string().nullable(),
    personName: z.string().nullable(),
    /** The agent that saved it, by name, and its block's title. */
    agentName: z.string().nullable(),
    nodeTitle: z.string().nullable(),
    ticketId: z.string().nullable(),
    ticketKey: z.string().nullable(),
    projectId: z.string().nullable(),
    /** The block's run on the ticket (1, 2…). */
    run: z.number().int().positive().nullable(),
});
export type MemorySource = z.infer<typeof MemorySource>;

/** How often agents read it, and the last time. */
export const MemoryUsage = z.object({
    /** How many tickets read it. */
    tickets: z.number().int().min(0),
    lastTicketId: z.string().nullable(),
    lastTicketKey: z.string().nullable(),
    lastProjectId: z.string().nullable(),
    lastUsedAt: z.iso.datetime().nullable(),
});
export type MemoryUsage = z.infer<typeof MemoryUsage>;

/** An approved memory a draft may contradict: the same name, or much the same description. */
export const MemoryConflict = z.object({
    id: MemoryId,
    name: z.string(),
    reason: z.enum(['sameName', 'similarDescription']),
});
export type MemoryConflict = z.infer<typeof MemoryConflict>;

/** One memory of a workspace. */
export const Memory = MemorySettings.extend({
    id: MemoryId,
    status: MemoryStatus,
    source: MemorySource,
    approvedByName: z.string().nullable(),
    approvedAt: z.iso.datetime().nullable(),
    updatedByName: z.string().nullable(),
    usage: MemoryUsage,
    /** Drafts: an approved memory it may contradict. */
    conflict: MemoryConflict.nullable().default(null),
    /** Starts at 1 and goes up by one on every save. */
    version: z.number().int().positive(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
});
export type Memory = z.infer<typeof Memory>;

/** `GET …/memories`, by name. */
export const MemoryList = z.object({ memories: z.array(Memory) });
export type MemoryList = z.infer<typeof MemoryList>;

/** `POST …/memories`: a person's memory is approved unless they keep it a draft. */
export const CreateMemoryInput = MemorySettings.extend({
    status: MemoryStatus.default(MemoryStatus.enum.approved),
});
export type CreateMemoryInput = z.infer<typeof CreateMemoryInput>;

/** `PUT …/memories/:memoryId`: every setting, and the version the person edited. */
export const UpdateMemoryInput = MemorySettings.extend({ version: z.number().int().positive() });
export type UpdateMemoryInput = z.infer<typeof UpdateMemoryInput>;

/** `POST …/memories/:memoryId/status`: approve a draft, mark it outdated or current again. */
export const SetMemoryStatusInput = z.object({
    status: MemoryStatus,
    version: z.number().int().positive(),
});
export type SetMemoryStatusInput = z.infer<typeof SetMemoryStatusInput>;

/** How a run came to have a memory: pinned on its ticket, "Always reads", or opened. */
export const MemoryUseHow = z.enum(['pinned', 'alwaysReads', 'opened']);
export type MemoryUseHow = z.infer<typeof MemoryUseHow>;

/** One run that had a memory. */
export const MemoryUse = z.object({
    memoryId: MemoryId,
    memoryName: z.string(),
    how: MemoryUseHow,
    ticketId: z.string().nullable(),
    ticketKey: z.string().nullable(),
    projectId: z.string().nullable(),
    agentName: z.string().nullable(),
    nodeTitle: z.string().nullable(),
    run: z.number().int().positive().nullable(),
    at: z.iso.datetime(),
});
export type MemoryUse = z.infer<typeof MemoryUse>;

/** `GET …/memories/:memoryId/uses`: newest first. */
export const MemoryUseList = z.object({ uses: z.array(MemoryUse) });
export type MemoryUseList = z.infer<typeof MemoryUseList>;

/**
 * `GET …/memories/tickets/:ticketId`: the memories pinned on a ticket, what its runs read, and
 * what its agents saved.
 */
export const TicketMemory = z.object({
    pinned: z.array(Memory),
    read: z.array(MemoryUse),
    saved: z.array(Memory),
});
export type TicketMemory = z.infer<typeof TicketMemory>;

/** `PUT …/memories/tickets/:ticketId/pins`: the memories its agents get in full. */
export const PinTicketMemoriesInput = z.object({
    memoryIds: z.array(MemoryId).max(MAX_PINNED_MEMORIES),
});
export type PinTicketMemoriesInput = z.infer<typeof PinTicketMemoriesInput>;

// The worker's side, for an agent job (only while it runs, with the worker's token):
//
//   GET  /api/worker-api/jobs/:jobId/memory               → JobMemoryContext
//   GET  /api/worker-api/jobs/:jobId/memory/read?name=    → JobMemoryAnswer
//   GET  /api/worker-api/jobs/:jobId/memory/search?query= → JobMemoryAnswer
//   POST /api/worker-api/jobs/:jobId/memory   JobMemorySaveInput → JobMemoryAnswer
//
// A job sees the approved memories of the workspace, of its ticket's project and of its
// ticket's repositories.

/** The agent's memory tools, as `claude` knows them. */
export const READ_MEMORY_TOOL = `mcp__${TOOLS_SERVER}__read_memory`;
export const SEARCH_MEMORY_TOOL = `mcp__${TOOLS_SERVER}__search_memory`;
export const SAVE_MEMORY_TOOL = `mcp__${TOOLS_SERVER}__save_memory`;

/** A memory as an agent's prompt lists it. */
export const JobMemoryEntry = z.object({
    name: z.string(),
    description: z.string(),
    /** `workspace`, `project`, or `repository <key>`. */
    scope: z.string(),
});
export type JobMemoryEntry = z.infer<typeof JobMemoryEntry>;

/** What an agent job starts with: every memory in scope, the pinned ones in full. */
export const JobMemoryContext = z.object({
    index: z.array(JobMemoryEntry),
    pinned: z.array(
        JobMemoryEntry.extend({ body: z.string(), how: MemoryUseHow.exclude(['opened']) }),
    ),
    /** Whether the block may save memories, and whether they wait for approval. */
    canSave: z.boolean(),
    needsApproval: z.boolean(),
});
export type JobMemoryContext = z.infer<typeof JobMemoryContext>;

/** What a memory tool answers the agent. */
export const JobMemoryAnswer = z.object({ text: z.string(), isError: z.boolean() });
export type JobMemoryAnswer = z.infer<typeof JobMemoryAnswer>;

/** `save_memory`'s arguments; `scope` is `workspace`, `project` or `repository:<key>`. */
export const JobMemorySaveInput = z.object({
    name: MemoryName,
    description: z.string().trim().min(1).max(MAX_MEMORY_DESCRIPTION_LENGTH),
    body: z.string().trim().min(1).max(MAX_MEMORY_BODY_LENGTH),
    scope: z.string().trim().max(120).nullable().default(null),
});
export type JobMemorySaveInput = z.infer<typeof JobMemorySaveInput>;

/** What an agent block's job carries about memory: what it always reads, whether it saves. */
export const AgentJobMemory = z.object({
    alwaysReads: z.array(MemoryId).max(MAX_PINNED_MEMORIES).default([]),
    canSave: z.boolean().default(false),
});
export type AgentJobMemory = z.infer<typeof AgentJobMemory>;

/**
 * Whether a text looks like it holds a key or a token: a private key block, a well-known token
 * prefix, or `secret|token|password|api key = <long value>`. Used to warn, never to refuse.
 */
export function looksLikeSecret(text: string): boolean {
    return SECRET_PATTERNS.some((pattern) => pattern.test(text));
}

const SECRET_PATTERNS: readonly RegExp[] = [
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{10,}/,
    /\bsk-[A-Za-z0-9_-]{20,}/,
    /\bgh[pousr]_[A-Za-z0-9]{20,}/,
    /\bgithub_pat_[A-Za-z0-9_]{20,}/,
    /\bxox[abpr]-[A-Za-z0-9-]{10,}/,
    /\bAKIA[0-9A-Z]{16}\b/,
    /\bAIza[0-9A-Za-z_-]{30,}/,
    /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
    /(?:secret|token|password|passwd|api[_-]?key)\s*[:=]\s*['"]?[A-Za-z0-9+/_\-.]{16,}/i,
];
