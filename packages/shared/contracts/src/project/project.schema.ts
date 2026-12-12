import { z } from 'zod';
import {
    MAX_PROJECT_REPOSITORIES,
    RepositoryBranch,
    RepositoryFolder,
    RepositoryId,
} from './repository.schema';

// Project contracts shared by the web app and the API. A project is a process: a name, the
// ticket prefix, a pipeline and ticket types. It may name default repositories (workspace
// repositories, repository.schema.ts) that its tickets start with; a project without any fits
// work that touches no code (QA, support, ops). It owns no worker: a ticket is pinned to a
// worker on its first job that needs a repository.
// Schemas set no messages: every refusal is identified by its zod issue code, path and params.

export const ProjectId = z.uuid();
export type ProjectId = z.infer<typeof ProjectId>;

/** The longest project name, counted after trimming. */
export const MAX_PROJECT_NAME_LENGTH = 60;
/** The shortest and longest project key. */
export const MIN_PROJECT_KEY_LENGTH = 2;
export const MAX_PROJECT_KEY_LENGTH = 6;
/** The longest description, counted after trimming. */
export const MAX_PROJECT_DESCRIPTION_LENGTH = 500;

export const ProjectName = z.string().trim().min(1).max(MAX_PROJECT_NAME_LENGTH);

/**
 * The project's key, the start of its ticket ids (`PAY-142`): 2 to 6 upper-case letters,
 * unique in the workspace.
 */
export const ProjectKey = z
    .string()
    .trim()
    .min(MIN_PROJECT_KEY_LENGTH)
    .max(MAX_PROJECT_KEY_LENGTH)
    .regex(/^[A-Z]+$/);
export type ProjectKey = z.infer<typeof ProjectKey>;

/** Kept for the code that names them by their earlier names. */
export const ProjectFolder = RepositoryFolder;
export type ProjectFolder = RepositoryFolder;
export const ProjectBranch = RepositoryBranch;
export type ProjectBranch = RepositoryBranch;

/**
 * A project's default repositories: workspace repositories by id, each once, the first one
 * primary. Its tickets start with them, and blocks set to "Project defaults" work in them.
 */
export const ProjectRepositoryIds = z
    .array(RepositoryId)
    .max(MAX_PROJECT_REPOSITORIES)
    .refine((ids) => new Set(ids).size === ids.length, { params: { reason: 'duplicate' } });

/** The longest ticket type name. */
export const MAX_TICKET_TYPE_LENGTH = 30;
/** How many ticket types a project may have. */
export const MAX_TICKET_TYPES = 20;

/** A ticket type's name ("Bug"): one line, compared without regard to case. */
export const TicketTypeName = z
    .string()
    .trim()
    .min(1)
    .max(MAX_TICKET_TYPE_LENGTH)
    .regex(/^[^\r\n]+$/);
export type TicketTypeName = z.infer<typeof TicketTypeName>;

/** The colours a ticket type may be shown in. */
export const TicketTypeColor = z.enum(['gray', 'blue', 'green', 'amber', 'red', 'violet']);
export type TicketTypeColor = z.infer<typeof TicketTypeColor>;

/** One kind of ticket a project has ("Bug"), with the colour it is shown in, if any. */
export const TicketType = z.object({ name: TicketTypeName, color: TicketTypeColor.nullable() });
export type TicketType = z.infer<typeof TicketType>;

/** The ticket types a project starts with. */
export const DEFAULT_TICKET_TYPES: readonly TicketType[] = [
    { name: 'Feature', color: 'blue' },
    { name: 'Bug', color: 'red' },
    { name: 'Chore', color: 'gray' },
];

/** A project's ticket types: each name once, without regard to case. */
export const TicketTypeList = z
    .array(TicketType)
    .max(MAX_TICKET_TYPES)
    .superRefine((types, ctx) => {
        const seen = new Set<string>();
        types.forEach(({ name }, index) => {
            const key = name.toLowerCase();
            if (seen.has(key)) {
                ctx.addIssue({
                    code: 'custom',
                    path: [index, 'name'],
                    params: { reason: 'duplicateType' },
                });
            }
            seen.add(key);
        });
    });

/** The highest max spend per ticket, in US dollars. */
export const MAX_TICKET_BUDGET_USD = 100_000;

/**
 * The most one ticket may spend, in US dollars, to the cent: checked between its jobs, never
 * during one.
 */
export const TicketBudgetUsd = z.number().min(0.01).max(MAX_TICKET_BUDGET_USD).multipleOf(0.01);

/** What its agents' saved memories are: drafts for a person to approve, or approved at once. */
export const AgentMemoriesMode = z.enum(['needApproval', 'saveDirectly']);
export type AgentMemoriesMode = z.infer<typeof AgentMemoriesMode>;

/** Everything a person sets on a project. */
export const ProjectSettings = z.object({
    name: ProjectName,
    key: ProjectKey,
    /** Its default repositories, by id; the first is primary. None for work without code. */
    repositoryIds: ProjectRepositoryIds.default([]),
    description: z.string().trim().max(MAX_PROJECT_DESCRIPTION_LENGTH),
    /** The kinds of ticket it has; a ticket may be one of them. */
    ticketTypes: TicketTypeList.default(() => DEFAULT_TICKET_TYPES.map((type) => ({ ...type }))),
    /**
     * "Max spend per ticket": what one of its tickets (or tasks) may spend before it waits for
     * a person, in US dollars; null (the default) for no cap. A running job is never stopped
     * by it: it is checked between jobs.
     */
    maxSpendPerTicketUsd: TicketBudgetUsd.nullable().default(null),
    /** "Agent memories": need approval (the default) or save directly. */
    agentMemories: AgentMemoriesMode.default(AgentMemoriesMode.enum.needApproval),
});
export type ProjectSettings = z.infer<typeof ProjectSettings>;

/** One project of a workspace. */
export const Project = ProjectSettings.extend({
    id: ProjectId,
    /** Starts at 1 and goes up by one on every save. */
    version: z.number().int().positive(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
});
export type Project = z.infer<typeof Project>;

/** `GET /api/workspaces/:workspaceId/projects`, by name. */
export const ProjectList = z.object({ projects: z.array(Project) });
export type ProjectList = z.infer<typeof ProjectList>;

/** `POST /api/workspaces/:workspaceId/projects`. */
export const CreateProjectInput = ProjectSettings;
export type CreateProjectInput = z.infer<typeof CreateProjectInput>;

/**
 * `PUT /api/workspaces/:workspaceId/projects/:projectId`: every setting, and the version the
 * person edited; a save on any other version is refused with `409`.
 */
export const UpdateProjectInput = ProjectSettings.extend({
    version: z.number().int().positive(),
});
export type UpdateProjectInput = z.infer<typeof UpdateProjectInput>;

/**
 * The codes the project endpoints answer with besides the shared ones: `ProjectNotFound` (404)
 * for a project the workspace does not have, or a caller who is not its member;
 * `ProjectKeyTaken` (409) for a key another project of the workspace has; `UnknownRepository`
 * (422) for a default repository the workspace does not have. A Member who asks to change a
 * project is refused with `NotAllowedForRole` (403), and a save on a stale version with
 * `Conflict` (409).
 */
export const ProjectErrorCode = z.enum(['ProjectNotFound', 'ProjectKeyTaken', 'UnknownRepository']);
export type ProjectErrorCode = z.infer<typeof ProjectErrorCode>;
