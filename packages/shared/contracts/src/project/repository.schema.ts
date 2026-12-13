import { z } from 'zod';
import { WorkerId } from '../worker/worker.schema';

// Repository contracts shared by the web app, the API and the worker. A repository is a
// workspace resource: a Git repository with a key, a name, a main branch, an optional remote
// URL, and the folders it is cloned in on the workspace's workers (at most one per worker).
// Projects name the repositories their tickets start with; pipeline and flow blocks name the
// ones they work in, by key. Schemas set no messages: every refusal is identified by its zod
// issue code, path and params.

export const RepositoryId = z.uuid();
export type RepositoryId = z.infer<typeof RepositoryId>;

/** The longest repository key and name. */
export const MAX_REPOSITORY_KEY_LENGTH = 30;
export const MAX_REPOSITORY_NAME_LENGTH = 60;
/** The longest folder path, counted after trimming. */
export const MAX_REPOSITORY_FOLDER_LENGTH = 1024;
/** The longest main branch name. */
export const MAX_REPOSITORY_BRANCH_LENGTH = 255;
/** The longest remote URL. */
export const MAX_REPOSITORY_REMOTE_LENGTH = 2000;
/** How many repositories a project, a block or a ticket may name. */
export const MAX_PROJECT_REPOSITORIES = 10;
/** How many workers a repository may have a folder on. */
export const MAX_REPOSITORY_LOCATIONS = 50;
/** The key a repository gets when its folder's name gives none. */
export const FALLBACK_REPOSITORY_KEY = 'main';
/** The main branch a new repository starts with. */
export const DEFAULT_MAIN_BRANCH = 'main';

/**
 * A repository's key in the workspace (`api`, `web`): lower-case letters, digits and `-`,
 * starting with a letter, unique in the workspace. It names the repository's folder in a
 * ticket's folder on the worker, and pipeline blocks refer to the repository by it.
 */
export const RepositoryKey = z
    .string()
    .trim()
    .min(1)
    .max(MAX_REPOSITORY_KEY_LENGTH)
    .regex(/^[a-z][a-z0-9-]*$/);
export type RepositoryKey = z.infer<typeof RepositoryKey>;

/**
 * A folder on a worker, as an absolute path: `/…` on Linux and macOS, `C:\…` or `C:/…` on
 * Windows. No `.` or `..` segment, so the path names one folder as written.
 */
export const RepositoryFolder = z
    .string()
    .trim()
    .min(1)
    .max(MAX_REPOSITORY_FOLDER_LENGTH)
    .regex(/^(\/|[A-Za-z]:[\\/])/)
    .refine((path) => Array.from(path).every((char) => char.charCodeAt(0) >= 0x20), {
        params: { reason: 'control' },
    })
    .refine((path) => path.split(/[\\/]/).every((part) => part !== '.' && part !== '..'), {
        params: { reason: 'relativeSegment' },
    });
export type RepositoryFolder = z.infer<typeof RepositoryFolder>;

/**
 * The branch tickets start from and land on, a Git branch name: letters, digits, `.`, `_`,
 * `-` and `/`, no `..`, `//`, leading `/` or `-`, trailing `/` or `.lock`.
 */
export const RepositoryBranch = z
    .string()
    .trim()
    .min(1)
    .max(MAX_REPOSITORY_BRANCH_LENGTH)
    .regex(/^(?![/-])(?!.*\/\/)(?!.*\.\.)(?!.*\/$)(?!.*\.lock$)[A-Za-z0-9._/-]+$/);
export type RepositoryBranch = z.infer<typeof RepositoryBranch>;

/** Where a repository is cloned on one worker. */
export const RepositoryLocation = z.object({ workerId: WorkerId, folder: RepositoryFolder });
export type RepositoryLocation = z.infer<typeof RepositoryLocation>;

/** A folder as compared for uniqueness: without trailing separators. */
export const folderIdentity = (folder: string): string => folder.trim().replace(/[\\/]+$/, '');

/** A repository's locations: at most one per worker. */
export const RepositoryLocationList = z
    .array(RepositoryLocation)
    .max(MAX_REPOSITORY_LOCATIONS)
    .superRefine((locations, ctx) => {
        const workers = new Set<string>();
        locations.forEach(({ workerId }, index) => {
            if (workers.has(workerId)) {
                ctx.addIssue({
                    code: 'custom',
                    path: [index, 'workerId'],
                    params: { reason: 'duplicateWorker' },
                });
            }
            workers.add(workerId);
        });
    });

/** Everything a person sets on a repository. */
export const RepositorySettings = z.object({
    key: RepositoryKey,
    /** How people call it (`API`); its key when left empty. */
    name: z.string().trim().max(MAX_REPOSITORY_NAME_LENGTH),
    mainBranch: RepositoryBranch,
    /**
     * Its `origin`, read from the folder when it was picked; null when unknown. A user name or
     * password in an http(s) URL is dropped: a token must never be stored here.
     */
    remoteUrl: z
        .string()
        .trim()
        .max(MAX_REPOSITORY_REMOTE_LENGTH)
        .transform((url) => url.replace(/^(https?:\/\/)[^@/]*@/i, '$1'))
        .nullable()
        .default(null),
    /** The workers it is cloned on, and where. */
    locations: RepositoryLocationList.default([]),
    /**
     * "Use the repository's .mcp.json": its own agents (`.claude/agents/*.md`) may use the MCP
     * servers its `.mcp.json` sets up. Off by default; only an Owner or an Admin edits it.
     */
    useMcpJson: z.boolean().default(false),
});
export type RepositorySettings = z.infer<typeof RepositorySettings>;

/** What uses a repository: a project's default repositories, or a block of a map. */
export const RepositoryUseKind = z.enum(['project', 'pipeline', 'flow']);
export type RepositoryUseKind = z.infer<typeof RepositoryUseKind>;

/**
 * One use of a repository: a project that starts its tickets with it (`project`), or a block of
 * a project's pipeline (`pipeline`) or of a flow (`flow`) that names it.
 */
export const RepositoryUse = z.object({
    kind: RepositoryUseKind,
    repositoryKey: z.string(),
    /** The project (`project`, `pipeline`) or the flow (`flow`). */
    ownerId: z.uuid(),
    ownerName: z.string(),
    nodeId: z.string().nullable(),
    nodeTitle: z.string().nullable(),
});
export type RepositoryUse = z.infer<typeof RepositoryUse>;

/** One repository of the workspace, as the web app reads it. */
export const Repository = RepositorySettings.extend({
    id: RepositoryId,
    /** Starts at 1 and goes up by one on every save. */
    version: z.number().int().positive(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    /** What uses it: projects, then pipeline and flow blocks. */
    usedBy: z.array(RepositoryUse).default([]),
});
export type Repository = z.infer<typeof Repository>;

/** `GET /api/workspaces/:workspaceId/repositories`, by key. */
export const RepositoryList = z.object({ repositories: z.array(Repository) });
export type RepositoryList = z.infer<typeof RepositoryList>;

/** `POST /api/workspaces/:workspaceId/repositories`. */
export const CreateRepositoryInput = RepositorySettings;
export type CreateRepositoryInput = z.input<typeof CreateRepositoryInput>;

/**
 * `PUT /api/workspaces/:workspaceId/repositories/:repositoryId`: every setting, and the version
 * the person edited; a save on any other version is refused with `409`.
 */
export const UpdateRepositoryInput = RepositorySettings.extend({
    version: z.number().int().positive(),
});
export type UpdateRepositoryInput = z.input<typeof UpdateRepositoryInput>;

/**
 * The `409` body of a delete of a used repository, or of a save that renames a used key: each
 * use.
 */
export const RepositoryInUseBody = z.object({
    code: z.literal('RepositoryInUse'),
    uses: z.array(RepositoryUse),
});
export type RepositoryInUseBody = z.infer<typeof RepositoryInUseBody>;

/**
 * The codes the repository endpoints answer with besides the shared ones:
 * `RepositoryNotFound` (404); `RepositoryKeyTaken` (409) for a key another repository of the
 * workspace has; `UnknownWorker` (422) for a location on a worker the workspace does not have;
 * `RepositoryInUse` (409, with `uses`) for a delete, or a key rename, of a repository that is
 * used. A Member who asks to change one is refused with `NotAllowedForRole` (403), and a save
 * on a stale version with `Conflict` (409).
 */
export const RepositoryErrorCode = z.enum([
    'RepositoryNotFound',
    'RepositoryKeyTaken',
    'UnknownWorker',
    'RepositoryInUse',
]);
export type RepositoryErrorCode = z.infer<typeof RepositoryErrorCode>;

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

/** A key from the folder that none of `taken` is: `api`, then `api-2`… */
export function freeRepositoryKey(folder: string, taken: ReadonlySet<string>): string {
    const base = repositoryKeyFromFolder(folder);
    if (!taken.has(base)) return base;
    for (let count = 2; ; count += 1) {
        const suffix = `-${count}`;
        const key = `${base.slice(0, MAX_REPOSITORY_KEY_LENGTH - suffix.length)}${suffix}`;
        if (!taken.has(key)) return key;
    }
}

/** The name a repository is shown by: its name, else its key. */
export const repositoryLabelOf = (repository: { key: string; name: string }): string =>
    repository.name.trim() === '' ? repository.key : repository.name;
