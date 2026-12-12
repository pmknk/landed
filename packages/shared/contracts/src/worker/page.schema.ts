import { z } from 'zod';

// Pages: a team's own HTML pages shown in Landed, in a sandboxed frame. A page's SOURCE (a
// repository's `.landed/pages/<name>/`, a folder on a worker the machine's owner allowed with
// `landed worker --pages-dir <path>`, or HTML written in Landed) is separate from where it is
// PLACED (under its worker, in projects' navigation, in the workspace's). Landed keeps a copy
// of each version (text and images, at most `MAX_PAGE_BYTES`), so a page opens while its
// worker is offline. What a page may read is declared in its `page.json` (`permissions`); a new
// page, and a version that asks for more, waits for an Owner or an Admin to approve it.

export const PageId = z.uuid();

/** A page folder's name: `queue-monitor`. */
export const PageFolderName = z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/)
    .refine((name) => name !== '.' && name !== '..');

/** The most a page's files may weigh together, in bytes (text as UTF-8, images decoded). */
export const MAX_PAGE_BYTES = 2 * 1024 * 1024;
/** The most files a page may have. */
export const MAX_PAGE_FILES = 100;

/** The icons a page may show with in the navigation. */
export const PageIcon = z.enum([
    'layout',
    'activity',
    'gauge',
    'chart',
    'list',
    'rocket',
    'database',
    'server',
    'bell',
    'bars',
]);
export type PageIcon = z.infer<typeof PageIcon>;

/**
 * One thing a page may do, as it asks in `page.json`:
 * - `tickets:read` a project's tickets (title, status, type, key; no comments, no secrets);
 * - `runs:read` a project's running and waiting tickets and the step they are at;
 * - `worker:http` one endpoint on its worker (`GET /queues`).
 */
export const PagePermission = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('tickets:read'), project: z.string().min(1).max(40) }),
    z.object({ kind: z.literal('runs:read'), project: z.string().min(1).max(40) }),
    z.object({
        kind: z.literal('worker:http'),
        method: z.enum(['GET', 'POST']),
        path: z
            .string()
            .regex(/^\/[A-Za-z0-9._~\-/]*$/)
            .max(200),
    }),
]);
export type PagePermission = z.infer<typeof PagePermission>;

/** A permission as one comparable string: `tickets:read web-app`, `worker:http GET /queues`. */
export function permissionKey(permission: PagePermission): string {
    switch (permission.kind) {
        case 'worker:http':
            return `worker:http ${permission.method} ${permission.path}`;
        default:
            return `${permission.kind} ${permission.project}`;
    }
}

/**
 * `page.json` as written in a page's folder:
 * `{ "title": "Queues", "icon": "activity", "permissions": { "tickets:read": ["web-app"],
 * "worker:http": ["GET /queues"] } }`.
 */
export const PageManifestFile = z.object({
    name: z.string().max(80).optional(),
    title: z.string().trim().min(1).max(120).optional(),
    description: z.string().max(300).optional(),
    icon: PageIcon.optional(),
    permissions: z
        .object({
            'tickets:read': z.array(z.string().min(1).max(40)).max(20).optional(),
            'runs:read': z.array(z.string().min(1).max(40)).max(20).optional(),
            'worker:http': z
                .array(z.string().regex(/^(GET|POST) \/[A-Za-z0-9._~\-/]*$/))
                .max(20)
                .optional(),
        })
        .strict()
        .optional(),
});
export type PageManifestFile = z.infer<typeof PageManifestFile>;

/** A page's manifest as Landed keeps it: its permissions as a list. */
export const PageManifest = z.object({
    title: z.string(),
    description: z.string().default(''),
    icon: PageIcon.default('layout'),
    permissions: z.array(PagePermission).default([]),
});
export type PageManifest = z.infer<typeof PageManifest>;

/** `page.json`'s text read into a manifest; `title` falls back to the folder's name. */
export function readPageManifest(
    text: string | null,
    folder: string,
): { manifest: PageManifest; error: string | null } {
    const fallback: PageManifest = {
        title: folder,
        description: '',
        icon: 'layout',
        permissions: [],
    };
    if (text === null) return { manifest: fallback, error: null };
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch (error) {
        return { manifest: fallback, error: `page.json is not JSON: ${String(error)}` };
    }
    const parsed = PageManifestFile.safeParse(raw);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        return {
            manifest: fallback,
            error: `page.json: ${issue?.path.join('.') || 'file'}: ${issue?.message ?? 'invalid'}`,
        };
    }
    const file = parsed.data;
    const permissions: PagePermission[] = [
        ...(file.permissions?.['tickets:read'] ?? []).map((project) => ({
            kind: 'tickets:read' as const,
            project,
        })),
        ...(file.permissions?.['runs:read'] ?? []).map((project) => ({
            kind: 'runs:read' as const,
            project,
        })),
        ...(file.permissions?.['worker:http'] ?? []).map((line) => {
            const [method, path] = line.split(' ') as ['GET' | 'POST', string];
            return { kind: 'worker:http' as const, method, path };
        }),
    ];
    return {
        manifest: {
            title: file.title ?? folder,
            description: file.description ?? '',
            icon: file.icon ?? 'layout',
            permissions,
        },
        error: null,
    };
}

/** One file of a page: text as UTF-8, images in base64. */
export const PageFile = z.object({
    path: z
        .string()
        .min(1)
        .max(200)
        .regex(/^(?!\/)(?!.*(^|\/)\.\.?(\/|$))[A-Za-z0-9._\-/]+$/),
    encoding: z.enum(['utf8', 'base64']),
    content: z.string(),
});
export type PageFile = z.infer<typeof PageFile>;

/** The file types a page may hold, by extension, and how each is served. */
export const PAGE_FILE_TYPES: Readonly<Record<string, { type: string; binary: boolean }>> = {
    html: { type: 'text/html; charset=utf-8', binary: false },
    css: { type: 'text/css; charset=utf-8', binary: false },
    js: { type: 'text/javascript; charset=utf-8', binary: false },
    mjs: { type: 'text/javascript; charset=utf-8', binary: false },
    json: { type: 'application/json; charset=utf-8', binary: false },
    txt: { type: 'text/plain; charset=utf-8', binary: false },
    md: { type: 'text/plain; charset=utf-8', binary: false },
    svg: { type: 'image/svg+xml', binary: false },
    png: { type: 'image/png', binary: true },
    jpg: { type: 'image/jpeg', binary: true },
    jpeg: { type: 'image/jpeg', binary: true },
    gif: { type: 'image/gif', binary: true },
    webp: { type: 'image/webp', binary: true },
};

/** The extension of a file path, lower case; '' without one. */
export const pageFileExtension = (path: string): string =>
    /\.([A-Za-z0-9]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';

/** Where a page comes from. */
export const PageSource = z.discriminatedUnion('kind', [
    z.object({
        kind: z.literal('repository'),
        repositoryId: z.uuid(),
        repositoryKey: z.string(),
        /** The folder under `.landed/pages/`. */
        folder: PageFolderName,
    }),
    z.object({
        kind: z.literal('workerFolder'),
        workerId: z.uuid(),
        /** One of the folders the worker was started with (`--pages-dir`), as it tells it. */
        dir: z.string().min(1).max(500),
        folder: PageFolderName,
    }),
    z.object({ kind: z.literal('landed') }),
]);
export type PageSource = z.infer<typeof PageSource>;

/** Where a page shows. */
export const PagePlacements = z.object({
    /** Under its worker, in the worker's Pages (a page from a worker folder only). */
    onWorker: z.boolean(),
    /** In these projects' navigation. */
    projectIds: z.array(z.uuid()).max(50),
    /** In the workspace's "Workspace pages". */
    workspace: z.boolean(),
    /** Its name in the navigation; the page's title without one. */
    navLabel: z.string().trim().max(60).nullable(),
    navIcon: PageIcon.nullable(),
});
export type PagePlacements = z.infer<typeof PagePlacements>;

/**
 * - `waitingForSync`: added, its first copy not received yet;
 * - `pending`: its newest version waits for approval (it never had an approved one, or the
 *   newest asks for more);
 * - `approved`: the newest version is approved;
 * - `rejected`: its newest version was rejected.
 */
export const PageStatus = z.enum(['waitingForSync', 'pending', 'approved', 'rejected']);
export type PageStatus = z.infer<typeof PageStatus>;

export const PageSummary = z.object({
    id: PageId,
    name: z.string(),
    title: z.string(),
    description: z.string(),
    icon: PageIcon,
    source: PageSource,
    /** The worker that sends its copies: a worker folder's, or the one that read the repository. */
    workerId: z.uuid().nullable(),
    placements: PagePlacements,
    status: PageStatus,
    /** The version everyone sees; null until one is approved. */
    approvedVersion: z.number().int().nullable(),
    latestVersion: z.number().int().nullable(),
    /** What the approved version may do. */
    permissions: z.array(PagePermission),
    /** What the version waiting for approval asks for, when one does. */
    pendingPermissions: z.array(PagePermission).nullable(),
    /** The last copy received from its source; null for a page made in Landed. */
    lastSyncedAt: z.iso.datetime().nullable(),
    /** Why the last copy could not be taken, e.g. "page.json has an error". */
    syncError: z.string().nullable(),
    /** Whether the worker that sends its copies is offline: the copy may be old. */
    stale: z.boolean(),
    size: z.number().int(),
    createdBy: z.uuid().nullable(),
    createdAt: z.iso.datetime(),
    /** Whether the person may pin it to projects and change its label. */
    canEdit: z.boolean(),
});
export type PageSummary = z.infer<typeof PageSummary>;

/** `GET /api/workspaces/:ws/pages`: the pages the person may see. */
export const PageList = z.object({ pages: z.array(PageSummary) });
export type PageList = z.infer<typeof PageList>;

/** A folder a worker found that could become a page. */
export const PageFolderEntry = z.object({
    folder: PageFolderName,
    hasIndex: z.boolean(),
    hasManifest: z.boolean(),
    title: z.string().nullable(),
    /** What its page.json asks for. */
    permissions: z.array(PagePermission).max(60).default([]),
    error: z.string().nullable(),
    /** A hash of its files, to tell when it changed; null without an index.html. */
    hash: z.string().max(100).nullable(),
});
export type PageFolderEntry = z.infer<typeof PageFolderEntry>;

/** `POST /api/worker-api/pages/sync`: what the worker found in its allowed folders and repos. */
export const WorkerPagesSync = z.object({
    dirs: z
        .array(
            z.object({
                dir: z.string().min(1).max(500),
                folders: z.array(PageFolderEntry).max(200),
                error: z.string().max(300).nullable().default(null),
            }),
        )
        .max(20),
    repositories: z
        .array(z.object({ repositoryId: z.uuid(), folders: z.array(PageFolderEntry).max(200) }))
        .max(100)
        .default([]),
});
export type WorkerPagesSync = z.infer<typeof WorkerPagesSync>;

/** Which folder a copy is about. */
export const WorkerPageRef = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('dir'), dir: z.string(), folder: PageFolderName }),
    z.object({ kind: z.literal('repository'), repositoryId: z.uuid(), folder: PageFolderName }),
]);
export type WorkerPageRef = z.infer<typeof WorkerPageRef>;

/** The answer to a sync: the copies Landed wants, and the repositories to look in. */
export const WorkerPagesSyncAnswer = z.object({
    want: z.array(WorkerPageRef),
    repositories: z.array(
        z.object({ repositoryId: z.uuid(), folder: z.string(), mainBranch: z.string() }),
    ),
});
export type WorkerPagesSyncAnswer = z.infer<typeof WorkerPagesSyncAnswer>;

/** `POST /api/worker-api/pages/bundle`: one page folder's files. */
export const WorkerPageBundle = z.object({
    ref: WorkerPageRef,
    hash: z.string().max(100),
    files: z.array(PageFile).max(MAX_PAGE_FILES),
});
export type WorkerPageBundle = z.infer<typeof WorkerPageBundle>;

/** `GET /api/workspaces/:ws/workers/:workerId/page-folders`. */
export const WorkerPageFolders = z.object({
    /** The folders the worker's owner allowed, as the worker tells them (`~/landed-pages`). */
    dirs: z.array(
        z.object({
            dir: z.string(),
            folders: z.array(PageFolderEntry),
            error: z.string().nullable(),
        }),
    ),
    repositories: z.array(
        z.object({
            repositoryId: z.uuid(),
            folders: z.array(PageFolderEntry),
        }),
    ),
    /** When the worker last told; null when it never did. */
    syncedAt: z.iso.datetime().nullable(),
});
export type WorkerPageFolders = z.infer<typeof WorkerPageFolders>;

/** `POST /api/workspaces/:ws/pages`. */
export const AddPageInput = z.object({
    source: z.discriminatedUnion('kind', [
        z.object({
            kind: z.literal('workerFolder'),
            workerId: z.uuid(),
            dir: z.string().min(1).max(500),
            folder: PageFolderName,
        }),
        z.object({
            kind: z.literal('repository'),
            repositoryId: z.uuid(),
            folder: PageFolderName,
        }),
        z.object({
            kind: z.literal('landed'),
            title: z.string().trim().min(1).max(120),
            html: z.string().max(MAX_PAGE_BYTES),
        }),
    ]),
    placements: PagePlacements,
});
export type AddPageInput = z.infer<typeof AddPageInput>;

/** `PUT /api/workspaces/:ws/pages/:pageId/placements`. */
export const UpdatePagePlacementsInput = PagePlacements;
export type UpdatePagePlacementsInput = z.infer<typeof UpdatePagePlacementsInput>;

/** `PUT /api/workspaces/:ws/pages/:pageId/content`: a page made in Landed, edited. */
export const UpdatePageContentInput = z.object({
    html: z.string().max(MAX_PAGE_BYTES),
    pageJson: z.string().max(20_000),
});
export type UpdatePageContentInput = z.infer<typeof UpdatePageContentInput>;

/** `POST …/pages/:pageId/review`: an Owner's or an Admin's decision on a version. */
export const ReviewPageInput = z.object({
    version: z.number().int().positive(),
    decision: z.enum(['approve', 'reject']),
    reason: z.string().max(500).optional(),
});
export type ReviewPageInput = z.infer<typeof ReviewPageInput>;

/** One version of a page as a reviewer reads it. */
export const PageVersionView = z.object({
    number: z.number().int(),
    manifest: PageManifest,
    /** `page.json` as written; null without one. */
    pageJson: z.string().nullable(),
    status: z.enum(['pending', 'approved', 'rejected', 'superseded']),
    files: z.array(z.object({ path: z.string(), size: z.number().int() })),
    createdAt: z.iso.datetime(),
});
export type PageVersionView = z.infer<typeof PageVersionView>;

/** `GET …/pages/:pageId/review`: the approved version beside the one that waits. */
export const PageReview = z.object({
    page: PageSummary,
    approved: PageVersionView.nullable(),
    pending: PageVersionView.nullable(),
    /** index.html's lines added and removed between the two. */
    indexChange: z.object({ added: z.number().int(), removed: z.number().int() }).nullable(),
});
export type PageReview = z.infer<typeof PageReview>;

/** `GET …/pages/:pageId/content`: a page made in Landed, to edit. */
export const PageContent = z.object({ html: z.string(), pageJson: z.string() });
export type PageContent = z.infer<typeof PageContent>;

/**
 * `GET …/pages/:pageId/frame?version=`: where the frame loads a version from, a short-lived
 * address that serves only that version's files.
 */
export const PageFrameAddress = z.object({ url: z.string(), version: z.number().int() });
export type PageFrameAddress = z.infer<typeof PageFrameAddress>;

export const PageErrorCode = z.enum([
    'PageNotFound',
    'NotAllowedToEditPage',
    'NotAllowedToReviewPage',
    'PageFolderNotAllowed',
    'PageTooLarge',
    'PageVersionNotPending',
]);
export type PageErrorCode = z.infer<typeof PageErrorCode>;
