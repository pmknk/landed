import { createHash } from 'node:crypto';
import type { Clock, IdGenerator } from '@landed/kernel';
import {
    PAGE_FILE_TYPES,
    WorkerStatus,
    pageFileExtension,
    readPageManifest,
    type AddPageInput,
    type PageContent,
    type PageFile,
    type PageFrameAddress,
    type PageList,
    type PageReview,
    type PageSource,
    type PageSummary,
    type PageVersionView,
    type ReviewPageInput,
    type UpdatePageContentInput,
    type UpdatePagePlacementsInput,
    type WorkerPageBundle,
    type WorkerPageFolders,
    type WorkerPagesSync,
    type WorkerPagesSyncAnswer,
} from '@landed/contracts';
import {
    addedPermissions,
    checkPageFiles,
    fileBytes,
    type PageRecord,
    type PageVersionRecord,
    type PageVersionStatus,
    type StoredPageFolders,
} from '../../domain/page/page';
import type { PageFrameTokens, PageRepositories, PageStore } from '../../domain/ports/page-store';
import type { WorkerRepository } from '../../domain/ports/worker.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { workerStatusAt } from '../../domain/worker/worker-status';
import {
    NotAllowedToEditPage,
    NotAllowedToReviewPage,
    PageFolderNotAllowed,
    PageNotFound,
    PageTooLarge,
    PageVersionNotPending,
} from '../../domain/worker.errors';
import { assertMember, workerOfMember } from '../workers/member-access';

// Pages (contracts `worker/page.schema.ts`). Who sees a page: everyone of the workspace once a
// version is approved; before that only the person who added it, the Owner and the Admins.
// Who changes where it shows: the person who added it, an Owner or an Admin; only an Owner or
// an Admin shows a page in the workspace's navigation, and only they approve. A worker's
// copies are taken only from the folders it reported (its `--pages-dir` folders and its
// repositories' `.landed/pages/`), never from a path the API was given.

export interface PageDeps {
    readonly pages: PageStore;
    readonly workers: WorkerRepository;
    readonly workspaces: Workspaces;
    readonly repositories: PageRepositories;
    readonly frames: PageFrameTokens;
    readonly ids: IdGenerator;
    readonly clock: Clock;
}

interface Viewer {
    readonly userId: string;
    readonly workspaceId: string;
}

/** How long a frame address works. */
const FRAME_TTL_MS = 60 * 60 * 1000;

const hashFiles = (files: readonly PageFile[]): string => {
    const hash = createHash('sha256');
    for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
        hash.update(file.path).update('\0').update(file.content).update('\0');
    }
    return hash.digest('hex');
};

const pageJsonOf = (files: readonly PageFile[]): string | null =>
    files.find(({ path }) => path === 'page.json')?.content ?? null;

function sourceOf(page: PageRecord): PageSource {
    if (page.sourceKind === 'repository' && page.repositoryId && page.folder) {
        return {
            kind: 'repository',
            repositoryId: page.repositoryId,
            repositoryKey: page.repositoryKey ?? '',
            folder: page.folder,
        };
    }
    if (page.sourceKind === 'workerFolder' && page.workerId && page.sourceDir && page.folder) {
        return {
            kind: 'workerFolder',
            workerId: page.workerId,
            dir: page.sourceDir,
            folder: page.folder,
        };
    }
    return { kind: 'landed' };
}

async function access(deps: PageDeps, viewer: Viewer): Promise<{ admin: boolean }> {
    await assertMember(deps.workspaces, viewer.userId, viewer.workspaceId);
    return { admin: await deps.workspaces.isOwnerOrAdmin(viewer.userId, viewer.workspaceId) };
}

const mayEdit = (page: PageRecord, userId: string, admin: boolean) =>
    admin || (page.createdBy !== null && page.createdBy === userId);

const maySee = (page: PageRecord, userId: string, admin: boolean) =>
    page.approvedVersion !== null || mayEdit(page, userId, admin);

async function summaryOf(
    deps: PageDeps,
    page: PageRecord,
    context: { userId: string; admin: boolean; online: (workerId: string) => boolean },
): Promise<PageSummary> {
    const approved =
        page.approvedVersion === null
            ? null
            : await deps.pages.getVersion(page.id, page.approvedVersion);
    const pending = await deps.pages.pendingVersion(page.id);
    const latest =
        page.latestVersion === null
            ? null
            : await deps.pages.getVersion(page.id, page.latestVersion);
    let status: PageSummary['status'] = 'approved';
    if (latest === null) status = 'waitingForSync';
    else if (pending !== null) status = 'pending';
    else if (latest.status === 'rejected') status = 'rejected';
    return {
        id: page.id,
        name: page.folder ?? page.title,
        title: page.title,
        description: page.description,
        icon: page.icon,
        source: sourceOf(page),
        workerId: page.workerId,
        placements: {
            onWorker: page.onWorker,
            projectIds: [...page.projectIds],
            workspace: page.onWorkspace,
            navLabel: page.navLabel,
            navIcon: page.navIcon,
        },
        status,
        approvedVersion: page.approvedVersion,
        latestVersion: page.latestVersion,
        permissions: approved?.manifest.permissions ?? [],
        pendingPermissions: pending?.manifest.permissions ?? null,
        lastSyncedAt: page.lastSyncedAt?.toISOString() ?? null,
        syncError: page.syncError,
        stale: page.workerId !== null && !context.online(page.workerId),
        size: latest?.size ?? 0,
        createdBy: page.createdBy,
        createdAt: page.createdAt.toISOString(),
        canEdit: mayEdit(page, context.userId, context.admin),
    };
}

async function onlineCheck(deps: PageDeps, workspaceId: string) {
    const now = deps.clock.now();
    const workers = await deps.workers.listByWorkspace(workspaceId);
    const online = new Set(
        workers
            .filter((worker) => workerStatusAt(worker.lastSeenAt, now) === WorkerStatus.enum.online)
            .map(({ id }) => id),
    );
    return (workerId: string) => online.has(workerId);
}

async function pageFor(
    deps: PageDeps,
    viewer: Viewer & { pageId: string },
): Promise<{ page: PageRecord; admin: boolean }> {
    const { admin } = await access(deps, viewer);
    const page = await deps.pages.get(viewer.workspaceId, viewer.pageId);
    if (page === null || !maySee(page, viewer.userId, admin)) throw new PageNotFound();
    return { page, admin };
}

/** The pages the person may see, by title. */
export class ListPages {
    constructor(private readonly deps: PageDeps) {}

    async execute(viewer: Viewer): Promise<PageList> {
        const { admin } = await access(this.deps, viewer);
        const online = await onlineCheck(this.deps, viewer.workspaceId);
        const all = await this.deps.pages.listByWorkspace(viewer.workspaceId);
        const shown = all.filter((page) => maySee(page, viewer.userId, admin));
        return {
            pages: await Promise.all(
                shown.map((page) =>
                    summaryOf(this.deps, page, { userId: viewer.userId, admin, online }),
                ),
            ),
        };
    }
}

/** The folders a worker allows for pages and the page folders in them and its repositories. */
export class GetWorkerPageFolders {
    constructor(private readonly deps: PageDeps) {}

    async execute(viewer: Viewer & { workerId: string }): Promise<WorkerPageFolders> {
        const worker = await workerOfMember(this.deps, viewer);
        const stored = await this.deps.pages.pageFolders(worker.id);
        if (stored === null) return { dirs: [], repositories: [], syncedAt: null };
        return {
            dirs: stored.folders.dirs.map((dir) => ({ ...dir, folders: [...dir.folders] })),
            repositories: stored.folders.repositories.map((repository) => ({
                ...repository,
                folders: [...repository.folders],
            })),
            syncedAt: stored.at.toISOString(),
        };
    }
}

/**
 * Adds a page. From a worker folder: only one of the folders the worker reported, by the
 * person who added the worker or an Owner or Admin. From a repository: a folder a worker found
 * under `.landed/pages/` on the main branch. Made in Landed: its HTML, version 1 at once. A
 * worker's or repository's page gets its first copy at the worker's next sync.
 */
export class AddPage {
    constructor(private readonly deps: PageDeps) {}

    async execute(viewer: Viewer & { input: AddPageInput }): Promise<PageSummary> {
        const { admin } = await access(this.deps, viewer);
        const { input } = viewer;
        if (input.placements.workspace && !admin) {
            throw new NotAllowedToEditPage(
                'Only an Owner or an Admin may show a page in the workspace navigation.',
            );
        }
        const now = this.deps.clock.now();
        const base = {
            id: this.deps.ids.next(),
            workspaceId: viewer.workspaceId,
            description: '',
            icon: 'layout' as const,
            onWorker: false,
            projectIds: [...new Set(input.placements.projectIds)],
            onWorkspace: input.placements.workspace,
            navLabel: input.placements.navLabel || null,
            navIcon: input.placements.navIcon,
            approvedVersion: null,
            latestVersion: null,
            syncedHash: null,
            lastSyncedAt: null,
            syncError: null,
            createdBy: viewer.userId,
            createdAt: now,
            updatedAt: now,
        };
        let page: PageRecord;
        const { source } = input;
        if (source.kind === 'workerFolder') {
            const worker = await workerOfMember(this.deps, {
                ...viewer,
                workerId: source.workerId,
            });
            if (!worker.mayOpenTerminal(viewer.userId, admin)) throw new NotAllowedToEditPage();
            const stored = await this.deps.pages.pageFolders(worker.id);
            const entry = stored?.folders.dirs
                .find(({ dir }) => dir === source.dir)
                ?.folders.find(({ folder }) => folder === source.folder);
            if (!entry?.hasIndex) throw new PageFolderNotAllowed();
            const taken = (await this.deps.pages.listByWorker(worker.id)).some(
                (one) => one.sourceDir === source.dir && one.folder === source.folder,
            );
            if (taken) throw new PageFolderNotAllowed();
            page = {
                ...base,
                sourceKind: 'workerFolder',
                workerId: worker.id,
                sourceDir: source.dir,
                repositoryId: null,
                repositoryKey: null,
                folder: source.folder,
                title: entry.title ?? source.folder,
                onWorker: input.placements.onWorker,
            };
        } else if (source.kind === 'repository') {
            const repository = (await this.deps.repositories.list(viewer.workspaceId)).find(
                ({ id }) => id === source.repositoryId,
            );
            if (!repository) throw new PageFolderNotAllowed();
            let found: { workerId: string; title: string | null } | null = null;
            for (const { workerId } of repository.locations) {
                const stored = await this.deps.pages.pageFolders(workerId);
                const entry = stored?.folders.repositories
                    .find(({ repositoryId }) => repositoryId === repository.id)
                    ?.folders.find(({ folder }) => folder === source.folder);
                if (entry?.hasIndex) {
                    found = { workerId, title: entry.title };
                    break;
                }
            }
            if (found === null) throw new PageFolderNotAllowed();
            const taken = (
                await this.deps.pages.listByRepository(viewer.workspaceId, repository.id)
            ).some((one) => one.folder === source.folder);
            if (taken) throw new PageFolderNotAllowed();
            page = {
                ...base,
                sourceKind: 'repository',
                workerId: found.workerId,
                sourceDir: null,
                repositoryId: repository.id,
                repositoryKey: repository.key,
                folder: source.folder,
                title: found.title ?? source.folder,
            };
        } else {
            page = {
                ...base,
                sourceKind: 'landed',
                workerId: null,
                sourceDir: null,
                repositoryId: null,
                repositoryKey: null,
                folder: null,
                title: source.title,
            };
        }
        await this.deps.pages.insert(page);
        if (source.kind === 'landed') {
            const pageJson = `${JSON.stringify({ title: source.title, permissions: {} }, null, 4)}\n`;
            page = await addVersion(
                this.deps,
                page,
                [
                    { path: 'index.html', encoding: 'utf8', content: source.html },
                    { path: 'page.json', encoding: 'utf8', content: pageJson },
                ],
                { submittedBy: viewer.userId, admin },
            );
        }
        const online = await onlineCheck(this.deps, viewer.workspaceId);
        return summaryOf(this.deps, page, { userId: viewer.userId, admin, online });
    }
}

/**
 * Keeps a new version of a page: approved at once when the page has an approved version and
 * the new one asks for nothing more, or when an Owner or an Admin wrote it in Landed;
 * otherwise it waits for approval, and an older version that waited is superseded.
 */
async function addVersion(
    deps: PageDeps,
    page: PageRecord,
    files: readonly PageFile[],
    by: { submittedBy: string | null; admin: boolean },
): Promise<PageRecord> {
    const size = checkPageFiles(files);
    const pageJson = pageJsonOf(files);
    const { manifest, error } = readPageManifest(pageJson, page.folder ?? page.title);
    if (error !== null) throw new PageTooLarge(error);
    const approved =
        page.approvedVersion === null
            ? null
            : await deps.pages.getVersion(page.id, page.approvedVersion);
    const asksMore =
        approved === null ||
        addedPermissions(approved.manifest.permissions, manifest.permissions).length > 0;
    const status: PageVersionStatus = by.admin || !asksMore ? 'approved' : 'pending';
    const now = deps.clock.now();
    const earlier = await deps.pages.pendingVersion(page.id);
    if (earlier !== null) {
        await deps.pages.setVersionStatus(page.id, earlier.number, 'superseded', {
            by: null,
            at: now,
            reason: null,
        });
    }
    const number = (page.latestVersion ?? 0) + 1;
    await deps.pages.insertVersion({
        pageId: page.id,
        number,
        manifest,
        pageJson,
        files,
        size,
        hash: hashFiles(files),
        status,
        submittedBy: by.submittedBy,
        decidedBy: status === 'approved' && by.admin ? by.submittedBy : null,
        decidedAt: status === 'approved' ? now : null,
        reason: null,
        createdAt: now,
    });
    const next: PageRecord = {
        ...page,
        title: manifest.title,
        description: manifest.description,
        icon: manifest.icon,
        latestVersion: number,
        approvedVersion: status === 'approved' ? number : page.approvedVersion,
        updatedAt: now,
    };
    await deps.pages.update(next);
    return next;
}

/** Where a page shows: its worker, projects, the workspace; its label and icon there. */
export class UpdatePagePlacements {
    constructor(private readonly deps: PageDeps) {}

    async execute(
        viewer: Viewer & { pageId: string; placements: UpdatePagePlacementsInput },
    ): Promise<PageSummary> {
        const { page, admin } = await pageFor(this.deps, viewer);
        if (!mayEdit(page, viewer.userId, admin)) throw new NotAllowedToEditPage();
        const { placements } = viewer;
        if (placements.workspace !== page.onWorkspace && !admin) {
            throw new NotAllowedToEditPage(
                'Only an Owner or an Admin may show a page in the workspace navigation.',
            );
        }
        const next: PageRecord = {
            ...page,
            onWorker: page.sourceKind === 'workerFolder' && placements.onWorker,
            projectIds: [...new Set(placements.projectIds)],
            onWorkspace: placements.workspace,
            navLabel: placements.navLabel || null,
            navIcon: placements.navIcon,
            updatedAt: this.deps.clock.now(),
        };
        await this.deps.pages.update(next);
        const online = await onlineCheck(this.deps, viewer.workspaceId);
        return summaryOf(this.deps, next, { userId: viewer.userId, admin, online });
    }
}

/** A page made in Landed: its newest HTML and page.json, to edit. */
export class GetPageContent {
    constructor(private readonly deps: PageDeps) {}

    async execute(viewer: Viewer & { pageId: string }): Promise<PageContent> {
        const { page } = await pageFor(this.deps, viewer);
        const latest =
            page.latestVersion === null
                ? null
                : await this.deps.pages.getVersion(page.id, page.latestVersion);
        const file = (path: string) =>
            latest?.files.find((one) => one.path === path && one.encoding === 'utf8')?.content;
        return { html: file('index.html') ?? '', pageJson: file('page.json') ?? '{}\n' };
    }
}

/** A page made in Landed, edited: a new version (approval as `addVersion` says). */
export class UpdatePageContent {
    constructor(private readonly deps: PageDeps) {}

    async execute(
        viewer: Viewer & { pageId: string; content: UpdatePageContentInput },
    ): Promise<PageSummary> {
        const { page, admin } = await pageFor(this.deps, viewer);
        if (page.sourceKind !== 'landed' || !mayEdit(page, viewer.userId, admin)) {
            throw new NotAllowedToEditPage();
        }
        const next = await addVersion(
            this.deps,
            page,
            [
                { path: 'index.html', encoding: 'utf8', content: viewer.content.html },
                { path: 'page.json', encoding: 'utf8', content: viewer.content.pageJson },
            ],
            { submittedBy: viewer.userId, admin },
        );
        const online = await onlineCheck(this.deps, viewer.workspaceId);
        return summaryOf(this.deps, next, { userId: viewer.userId, admin, online });
    }
}

function versionView(version: PageVersionRecord): PageVersionView {
    return {
        number: version.number,
        manifest: version.manifest,
        pageJson: version.pageJson,
        status: version.status,
        files: version.files.map((file) => ({ path: file.path, size: fileBytes(file) })),
        createdAt: version.createdAt.toISOString(),
    };
}

/** Lines added and removed between two texts, counted as multisets of lines. */
function lineChange(before: string, after: string): { added: number; removed: number } {
    const count = (text: string) => {
        const map = new Map<string, number>();
        for (const line of text.split('\n')) map.set(line, (map.get(line) ?? 0) + 1);
        return map;
    };
    const a = count(before);
    const b = count(after);
    let added = 0;
    let removed = 0;
    for (const [line, n] of b) added += Math.max(0, n - (a.get(line) ?? 0));
    for (const [line, n] of a) removed += Math.max(0, n - (b.get(line) ?? 0));
    return { added, removed };
}

/** The approved version beside the one waiting for approval. */
export class GetPageReview {
    constructor(private readonly deps: PageDeps) {}

    async execute(viewer: Viewer & { pageId: string }): Promise<PageReview> {
        const { page, admin } = await pageFor(this.deps, viewer);
        const approved =
            page.approvedVersion === null
                ? null
                : await this.deps.pages.getVersion(page.id, page.approvedVersion);
        const pending = await this.deps.pages.pendingVersion(page.id);
        const index = (version: PageVersionRecord | null) =>
            version?.files.find(({ path }) => path === 'index.html')?.content ?? '';
        const online = await onlineCheck(this.deps, viewer.workspaceId);
        return {
            page: await summaryOf(this.deps, page, { userId: viewer.userId, admin, online }),
            approved: approved ? versionView(approved) : null,
            pending: pending ? versionView(pending) : null,
            indexChange: approved && pending ? lineChange(index(approved), index(pending)) : null,
        };
    }
}

/** An Owner or an Admin approves or rejects the version that waits. */
export class ReviewPage {
    constructor(private readonly deps: PageDeps) {}

    async execute(
        viewer: Viewer & { pageId: string; review: ReviewPageInput },
    ): Promise<PageSummary> {
        const { page, admin } = await pageFor(this.deps, viewer);
        if (!admin) throw new NotAllowedToReviewPage();
        const pending = await this.deps.pages.pendingVersion(page.id);
        if (pending === null || pending.number !== viewer.review.version) {
            throw new PageVersionNotPending();
        }
        const now = this.deps.clock.now();
        const approve = viewer.review.decision === 'approve';
        await this.deps.pages.setVersionStatus(
            page.id,
            pending.number,
            approve ? 'approved' : 'rejected',
            { by: viewer.userId, at: now, reason: viewer.review.reason ?? null },
        );
        const next: PageRecord = {
            ...page,
            approvedVersion: approve ? pending.number : page.approvedVersion,
            updatedAt: now,
        };
        await this.deps.pages.update(next);
        const online = await onlineCheck(this.deps, viewer.workspaceId);
        return summaryOf(this.deps, next, { userId: viewer.userId, admin, online });
    }
}

/**
 * A short-lived address of a version's files for the frame: the approved version for
 * everyone; the one waiting for approval only for who may edit or review the page.
 */
export class GetPageFrame {
    constructor(private readonly deps: PageDeps) {}

    async execute(
        viewer: Viewer & { pageId: string; which: 'approved' | 'pending' },
    ): Promise<PageFrameAddress> {
        const { page, admin } = await pageFor(this.deps, viewer);
        let version: number | null = page.approvedVersion;
        if (viewer.which === 'pending' || version === null) {
            if (!mayEdit(page, viewer.userId, admin)) throw new PageNotFound();
            version = (await this.deps.pages.pendingVersion(page.id))?.number ?? page.latestVersion;
        }
        if (version === null) throw new PageNotFound();
        const expires = new Date(this.deps.clock.now().getTime() + FRAME_TTL_MS);
        const token = this.deps.frames.sign(page.id, version, expires);
        return { url: `/api/page-frames/${token}/index.html`, version };
    }
}

/** A file of a page version, by a frame address: its type and bytes. */
export class ServePageFile {
    constructor(private readonly deps: PageDeps) {}

    async execute(input: {
        token: string;
        path: string;
    }): Promise<{ type: string; body: Buffer } | null> {
        const ref = this.deps.frames.verify(input.token, this.deps.clock.now());
        if (ref === null) return null;
        const version = await this.deps.pages.getVersion(ref.pageId, ref.version);
        const file = version?.files.find(({ path }) => path === input.path);
        const type = file ? PAGE_FILE_TYPES[pageFileExtension(file.path)] : undefined;
        if (!file || !type || file.path === 'page.json') return null;
        return {
            type: type.type,
            body: Buffer.from(file.content, file.encoding === 'base64' ? 'base64' : 'utf8'),
        };
    }
}

/**
 * A worker tells what it found: kept for the Add page dialog and the Pages tab; the pages it
 * sends copies of are marked synced, or wanted when their files changed.
 */
export class SyncWorkerPages {
    constructor(private readonly deps: PageDeps) {}

    async execute(input: {
        worker: { workerId: string; workspaceId: string };
        sync: WorkerPagesSync;
    }): Promise<WorkerPagesSyncAnswer> {
        const { worker, sync } = input;
        const now = this.deps.clock.now();
        const repositories = (await this.deps.repositories.list(worker.workspaceId)).flatMap(
            (repository) =>
                repository.locations
                    .filter(({ workerId }) => workerId === worker.workerId)
                    .map(({ folder }) => ({
                        repositoryId: repository.id,
                        folder,
                        mainBranch: repository.mainBranch,
                    })),
        );
        const mine = new Set(repositories.map(({ repositoryId }) => repositoryId));
        const folders: StoredPageFolders = {
            dirs: sync.dirs,
            repositories: sync.repositories.filter(({ repositoryId }) => mine.has(repositoryId)),
        };
        await this.deps.pages.savePageFolders(worker.workerId, folders, now);

        const want: WorkerPagesSyncAnswer['want'] = [];
        const pages = [
            ...(await this.deps.pages.listByWorker(worker.workerId)).filter(
                ({ sourceKind }) => sourceKind === 'workerFolder',
            ),
            ...(
                await Promise.all(
                    [...mine].map((id) => this.deps.pages.listByRepository(worker.workspaceId, id)),
                )
            ).flat(),
        ];
        for (const page of pages) {
            const entry =
                page.sourceKind === 'workerFolder'
                    ? folders.dirs
                          .find(({ dir }) => dir === page.sourceDir)
                          ?.folders.find(({ folder }) => folder === page.folder)
                    : folders.repositories
                          .find(({ repositoryId }) => repositoryId === page.repositoryId)
                          ?.folders.find(({ folder }) => folder === page.folder);
            let next: PageRecord = { ...page, workerId: worker.workerId };
            if (!entry?.hasIndex || entry.hash === null) {
                next = { ...next, syncError: 'The folder or its index.html is gone.' };
            } else if (entry.error !== null) {
                next = { ...next, syncError: entry.error };
            } else if (entry.hash !== page.syncedHash) {
                want.push(
                    page.sourceKind === 'workerFolder'
                        ? { kind: 'dir', dir: page.sourceDir ?? '', folder: entry.folder }
                        : {
                              kind: 'repository',
                              repositoryId: page.repositoryId ?? '',
                              folder: entry.folder,
                          },
                );
            } else {
                next = { ...next, lastSyncedAt: now, syncError: null };
            }
            if (
                next.syncError !== page.syncError ||
                next.lastSyncedAt !== page.lastSyncedAt ||
                next.workerId !== page.workerId
            ) {
                await this.deps.pages.update(next);
            }
        }
        return { want, repositories };
    }
}

/** A worker sends a page folder's files: a new version of each page made from that folder. */
export class ReceivePageBundle {
    constructor(private readonly deps: PageDeps) {}

    async execute(input: {
        worker: { workerId: string; workspaceId: string };
        bundle: WorkerPageBundle;
    }): Promise<void> {
        const { worker, bundle } = input;
        const { ref } = bundle;
        let pages: PageRecord[];
        if (ref.kind === 'dir') {
            pages = (await this.deps.pages.listByWorker(worker.workerId)).filter(
                (page) =>
                    page.sourceKind === 'workerFolder' &&
                    page.sourceDir === ref.dir &&
                    page.folder === ref.folder,
            );
        } else {
            const has = (await this.deps.repositories.list(worker.workspaceId)).some(
                (repository) =>
                    repository.id === ref.repositoryId &&
                    repository.locations.some(({ workerId }) => workerId === worker.workerId),
            );
            pages = has
                ? (
                      await this.deps.pages.listByRepository(worker.workspaceId, ref.repositoryId)
                  ).filter((page) => page.folder === ref.folder)
                : [];
        }
        const now = this.deps.clock.now();
        for (const page of pages) {
            try {
                const next = await addVersion(this.deps, page, bundle.files, {
                    submittedBy: null,
                    admin: false,
                });
                await this.deps.pages.update({
                    ...next,
                    syncedHash: bundle.hash,
                    lastSyncedAt: now,
                    syncError: null,
                });
            } catch (error) {
                if (!(error instanceof PageTooLarge)) throw error;
                await this.deps.pages.update({
                    ...page,
                    syncedHash: bundle.hash,
                    syncError: error.message,
                });
            }
        }
    }
}
