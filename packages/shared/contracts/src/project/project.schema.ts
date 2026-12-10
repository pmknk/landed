import { z } from 'zod';
import { WorkerId } from '../worker/worker.schema';

// Project contracts shared by the web app and the API. A project is one or more repositories,
// each a folder on the project's one worker; each of its tickets runs through the project's
// pipeline, with a worktree of every repository on the ticket's branch.
// Schemas set no messages: every refusal is identified by its zod issue code, path and params.

export const ProjectId = z.uuid();
export type ProjectId = z.infer<typeof ProjectId>;

/** The longest project name, counted after trimming. */
export const MAX_PROJECT_NAME_LENGTH = 60;
/** The shortest and longest project key. */
export const MIN_PROJECT_KEY_LENGTH = 2;
export const MAX_PROJECT_KEY_LENGTH = 6;
/** The longest folder path, counted after trimming. */
export const MAX_PROJECT_FOLDER_LENGTH = 1024;
/** The longest main branch name. */
export const MAX_PROJECT_BRANCH_LENGTH = 255;
/** The longest description, counted after trimming. */
export const MAX_PROJECT_DESCRIPTION_LENGTH = 500;
/** The main branch a new project starts with. */
export const DEFAULT_MAIN_BRANCH = 'main';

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

/**
 * The repository folder on the worker, as an absolute path: `/…` on Linux and macOS, `C:\…`
 * or `C:/…` on Windows. No `.` or `..` segment, so the path names one folder as written.
 */
export const ProjectFolder = z
    .string()
    .trim()
    .min(1)
    .max(MAX_PROJECT_FOLDER_LENGTH)
    .regex(/^(\/|[A-Za-z]:[\\/])/)
    .refine((path) => Array.from(path).every((char) => char.charCodeAt(0) >= 0x20), {
        params: { reason: 'control' },
    })
    .refine((path) => path.split(/[\\/]/).every((part) => part !== '.' && part !== '..'), {
        params: { reason: 'relativeSegment' },
    });
export type ProjectFolder = z.infer<typeof ProjectFolder>;

/**
 * The branch tickets start from and land on, a Git branch name: letters, digits, `.`, `_`,
 * `-` and `/`, no `..`, `//`, leading `/` or `-`, trailing `/` or `.lock`.
 */
export const ProjectBranch = z
    .string()
    .trim()
    .min(1)
    .max(MAX_PROJECT_BRANCH_LENGTH)
    .regex(/^(?![/-])(?!.*\/\/)(?!.*\.\.)(?!.*\/$)(?!.*\.lock$)[A-Za-z0-9._/-]+$/);
export type ProjectBranch = z.infer<typeof ProjectBranch>;

/** The longest repository key and name. */
export const MAX_REPOSITORY_KEY_LENGTH = 30;
export const MAX_REPOSITORY_NAME_LENGTH = 60;
/** How many repositories a project may have. */
export const MAX_PROJECT_REPOSITORIES = 10;
/** The key a repository gets when its folder's name gives none. */
export const FALLBACK_REPOSITORY_KEY = 'main';

/**
 * A repository's key in its project (`api`, `web`): lower-case letters, digits and `-`,
 * starting with a letter. It names the repository's folder in a ticket's folder on the worker,
 * and pipeline blocks refer to the repository by it.
 */
export const RepositoryKey = z
    .string()
    .trim()
    .min(1)
    .max(MAX_REPOSITORY_KEY_LENGTH)
    .regex(/^[a-z][a-z0-9-]*$/);
export type RepositoryKey = z.infer<typeof RepositoryKey>;

/** One repository of a project: a folder on the project's worker and its main branch. */
export const ProjectRepository = z.object({
    key: RepositoryKey,
    /** How people call it (`API`); its key when left empty. */
    name: z.string().trim().max(MAX_REPOSITORY_NAME_LENGTH),
    folder: ProjectFolder,
    mainBranch: ProjectBranch,
    /** The project's main repository: agents start in it and script blocks run in it. */
    primary: z.boolean(),
});
export type ProjectRepository = z.infer<typeof ProjectRepository>;

/** A folder as compared for uniqueness: without trailing separators. */
const folderIdentity = (folder: string): string => folder.trim().replace(/[\\/]+$/, '');

/**
 * A project's repositories: 1 to 10, each key and each folder once, and exactly one primary.
 */
export const ProjectRepositoryList = z
    .array(ProjectRepository)
    .min(1)
    .max(MAX_PROJECT_REPOSITORIES)
    .superRefine((repositories, ctx) => {
        const keys = new Set<string>();
        const folders = new Set<string>();
        repositories.forEach(({ key, folder }, index) => {
            if (keys.has(key)) {
                ctx.addIssue({
                    code: 'custom',
                    path: [index, 'key'],
                    params: { reason: 'duplicateKey' },
                });
            }
            keys.add(key);
            const identity = folderIdentity(folder);
            if (folders.has(identity)) {
                ctx.addIssue({
                    code: 'custom',
                    path: [index, 'folder'],
                    params: { reason: 'duplicateFolder' },
                });
            }
            folders.add(identity);
        });
        const primaries = repositories.filter(({ primary }) => primary).length;
        if (repositories.length > 0 && primaries !== 1) {
            ctx.addIssue({
                code: 'custom',
                path: [0, 'primary'],
                params: { reason: 'onePrimary' },
            });
        }
    });

/** The project's primary repository: the one marked so, else the first. */
export function primaryRepositoryOf<T extends { readonly primary: boolean }>(
    repositories: readonly T[],
): T | undefined {
    return repositories.find(({ primary }) => primary) ?? repositories[0];
}

/**
 * The key a repository gets from its folder: the folder's last name in lower-case kebab case
 * (`/src/Payments_API` → `payments-api`); `main` when that leaves no key.
 */
export function repositoryKeyFromFolder(folder: string): string {
    const base =
        folder
            .trim()
            .replace(/[\\/]+$/, '')
            .split(/[\\/]/)
            .pop() ?? '';
    const slug = base
        .normalize('NFKD')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^[^a-z]+/, '')
        .slice(0, MAX_REPOSITORY_KEY_LENGTH)
        .replace(/-+$/, '');
    return slug === '' ? FALLBACK_REPOSITORY_KEY : slug;
}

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

/** Everything a person sets on a project. */
export const ProjectSettings = z.object({
    name: ProjectName,
    key: ProjectKey,
    /** The worker the project's tickets run on: one of the workspace's workers. */
    workerId: WorkerId,
    /** Its repositories on that worker; exactly one is primary. */
    repositories: ProjectRepositoryList,
    description: z.string().trim().max(MAX_PROJECT_DESCRIPTION_LENGTH),
    /** The kinds of ticket it has; a ticket may be one of them. */
    ticketTypes: TicketTypeList.default(() => DEFAULT_TICKET_TYPES.map((type) => ({ ...type }))),
});
export type ProjectSettings = z.infer<typeof ProjectSettings>;

/** One project of a workspace. */
export const Project = ProjectSettings.extend({
    id: ProjectId,
    /**
     * The worker it runs on; null once that worker was deleted: the project then needs a
     * worker before its tickets can run.
     */
    workerId: WorkerId.nullable(),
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

/** A block of the project's pipeline that names a repository. */
export const RepositoryUse = z.object({
    repositoryKey: z.string(),
    nodeId: z.string(),
    nodeTitle: z.string(),
});
export type RepositoryUse = z.infer<typeof RepositoryUse>;

/**
 * The `409` body of a save that removes (or renames) repositories its pipeline's blocks still
 * name: each such block, by repository.
 */
export const RepositoryInUseBody = z.object({
    code: z.literal('RepositoryInUse'),
    uses: z.array(RepositoryUse),
});
export type RepositoryInUseBody = z.infer<typeof RepositoryInUseBody>;

/**
 * The codes the project endpoints answer with besides the shared ones: `ProjectNotFound` (404)
 * for a project the workspace does not have, or a caller who is not its member;
 * `ProjectKeyTaken` (409) for a key another project of the workspace has; `UnknownWorker`
 * (422) for a worker the workspace does not have; `RepositoryInUse` (409, with `uses`) for a
 * save that removes or renames a repository a block of the pipeline names. A Member who asks to change a
 * project is refused with `NotAllowedForRole` (403), and a save on a stale version with
 * `Conflict` (409).
 */
export const ProjectErrorCode = z.enum([
    'ProjectNotFound',
    'ProjectKeyTaken',
    'UnknownWorker',
    'RepositoryInUse',
]);
export type ProjectErrorCode = z.infer<typeof ProjectErrorCode>;
