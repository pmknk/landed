import { PageFile, PageIcon, PageManifest } from '@landed/contracts';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type {
    PageRecord,
    PageSourceKind,
    PageVersionRecord,
    PageVersionStatus,
    StoredPageFolders,
} from '../../domain/page/page';
import type { PageStore } from '../../domain/ports/page-store';
import type { WorkerDatabase } from '../db/database';
import { pages, pageVersions, workers } from '../db/schema';

type PageRow = typeof pages.$inferSelect;
type VersionRow = typeof pageVersions.$inferSelect;

const ProjectIds = z.array(z.string());
const Files = z.array(PageFile);
const Folders = z.object({
    dirs: z.array(
        z.object({
            dir: z.string(),
            folders: z.array(z.any()),
            error: z.string().nullable(),
        }),
    ),
    repositories: z.array(z.object({ repositoryId: z.string(), folders: z.array(z.any()) })),
});

function toPage(row: PageRow): PageRecord {
    return {
        id: row.id,
        workspaceId: row.workspaceId,
        sourceKind: row.sourceKind as PageSourceKind,
        workerId: row.workerId,
        sourceDir: row.sourceDir,
        repositoryId: row.repositoryId,
        repositoryKey: row.repositoryKey,
        folder: row.folder,
        title: row.title,
        description: row.description,
        icon: PageIcon.catch('layout').parse(row.icon),
        onWorker: row.onWorker,
        projectIds: ProjectIds.catch([]).parse(row.projectIds),
        onWorkspace: row.onWorkspace,
        navLabel: row.navLabel,
        navIcon: row.navIcon === null ? null : PageIcon.catch('layout').parse(row.navIcon),
        approvedVersion: row.approvedVersion,
        latestVersion: row.latestVersion,
        syncedHash: row.syncedHash,
        lastSyncedAt: row.lastSyncedAt,
        syncError: row.syncError,
        createdBy: row.createdBy,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    };
}

function toVersion(row: VersionRow): PageVersionRecord {
    return {
        pageId: row.pageId,
        number: row.number,
        manifest: PageManifest.parse(row.manifest),
        pageJson: row.pageJson,
        files: Files.catch([]).parse(row.files),
        size: row.size,
        hash: row.hash,
        status: row.status as PageVersionStatus,
        submittedBy: row.submittedBy,
        decidedBy: row.decidedBy,
        decidedAt: row.decidedAt,
        reason: row.reason,
        createdAt: row.createdAt,
    };
}

/** Pages and their versions in Postgres; a worker's page folders on its row. */
export class DrizzlePageStore implements PageStore {
    constructor(private readonly db: WorkerDatabase) {}

    async listByWorkspace(workspaceId: string): Promise<PageRecord[]> {
        const rows = await this.db
            .select()
            .from(pages)
            .where(eq(pages.workspaceId, workspaceId))
            .orderBy(asc(pages.title), asc(pages.id));
        return rows.map(toPage);
    }

    async get(workspaceId: string, pageId: string): Promise<PageRecord | null> {
        if (!z.uuid().safeParse(pageId).success) return null;
        const [row] = await this.db
            .select()
            .from(pages)
            .where(and(eq(pages.workspaceId, workspaceId), eq(pages.id, pageId)));
        return row === undefined ? null : toPage(row);
    }

    async listByWorker(workerId: string): Promise<PageRecord[]> {
        const rows = await this.db.select().from(pages).where(eq(pages.workerId, workerId));
        return rows.map(toPage);
    }

    async listByRepository(workspaceId: string, repositoryId: string): Promise<PageRecord[]> {
        const rows = await this.db
            .select()
            .from(pages)
            .where(and(eq(pages.workspaceId, workspaceId), eq(pages.repositoryId, repositoryId)));
        return rows.map(toPage);
    }

    async insert(page: PageRecord): Promise<void> {
        await this.db.insert(pages).values({ ...page, projectIds: [...page.projectIds] });
    }

    async update(page: PageRecord): Promise<void> {
        const { id, ...rest } = page;
        await this.db
            .update(pages)
            .set({ ...rest, projectIds: [...page.projectIds] })
            .where(eq(pages.id, id));
    }

    async getVersion(pageId: string, number: number): Promise<PageVersionRecord | null> {
        if (!z.uuid().safeParse(pageId).success) return null;
        const [row] = await this.db
            .select()
            .from(pageVersions)
            .where(and(eq(pageVersions.pageId, pageId), eq(pageVersions.number, number)));
        return row === undefined ? null : toVersion(row);
    }

    async insertVersion(version: PageVersionRecord): Promise<void> {
        await this.db.insert(pageVersions).values({ ...version, files: [...version.files] });
    }

    async setVersionStatus(
        pageId: string,
        number: number,
        status: PageVersionStatus,
        decision: { by: string | null; at: Date | null; reason: string | null },
    ): Promise<void> {
        await this.db
            .update(pageVersions)
            .set({
                status,
                decidedBy: decision.by,
                decidedAt: decision.at,
                reason: decision.reason,
            })
            .where(and(eq(pageVersions.pageId, pageId), eq(pageVersions.number, number)));
    }

    async pendingVersion(pageId: string): Promise<PageVersionRecord | null> {
        const [row] = await this.db
            .select()
            .from(pageVersions)
            .where(and(eq(pageVersions.pageId, pageId), eq(pageVersions.status, 'pending')));
        return row === undefined ? null : toVersion(row);
    }

    async savePageFolders(workerId: string, folders: StoredPageFolders, at: Date): Promise<void> {
        await this.db
            .update(workers)
            .set({ pageFolders: folders, pageFoldersAt: at })
            .where(eq(workers.id, workerId));
    }

    async pageFolders(workerId: string): Promise<{ folders: StoredPageFolders; at: Date } | null> {
        const [row] = await this.db
            .select({ folders: workers.pageFolders, at: workers.pageFoldersAt })
            .from(workers)
            .where(eq(workers.id, workerId));
        if (!row || row.folders === null || row.at === null) return null;
        const parsed = Folders.safeParse(row.folders);
        return parsed.success
            ? { folders: parsed.data as unknown as StoredPageFolders, at: row.at }
            : null;
    }
}
