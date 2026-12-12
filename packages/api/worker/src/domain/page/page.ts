import {
    MAX_PAGE_BYTES,
    MAX_PAGE_FILES,
    PAGE_FILE_TYPES,
    pageFileExtension,
    permissionKey,
    type PageFile,
    type PageFolderEntry,
    type PageIcon,
    type PageManifest,
    type PagePermission,
} from '@landed/contracts';
import { PageTooLarge } from '../worker.errors';

/** Where a page comes from, as stored. */
export type PageSourceKind = 'repository' | 'workerFolder' | 'landed';

/** A page as the worker context keeps it. */
export interface PageRecord {
    readonly id: string;
    readonly workspaceId: string;
    readonly sourceKind: PageSourceKind;
    readonly workerId: string | null;
    readonly sourceDir: string | null;
    readonly repositoryId: string | null;
    readonly repositoryKey: string | null;
    readonly folder: string | null;
    readonly title: string;
    readonly description: string;
    readonly icon: PageIcon;
    readonly onWorker: boolean;
    readonly projectIds: readonly string[];
    readonly onWorkspace: boolean;
    readonly navLabel: string | null;
    readonly navIcon: PageIcon | null;
    readonly approvedVersion: number | null;
    readonly latestVersion: number | null;
    readonly syncedHash: string | null;
    readonly lastSyncedAt: Date | null;
    readonly syncError: string | null;
    readonly createdBy: string | null;
    readonly createdAt: Date;
    readonly updatedAt: Date;
}

export type PageVersionStatus = 'pending' | 'approved' | 'rejected' | 'superseded';

/** One version of a page: what it may do and its files. */
export interface PageVersionRecord {
    readonly pageId: string;
    readonly number: number;
    readonly manifest: PageManifest;
    readonly pageJson: string | null;
    readonly files: readonly PageFile[];
    readonly size: number;
    readonly hash: string;
    readonly status: PageVersionStatus;
    readonly submittedBy: string | null;
    readonly decidedBy: string | null;
    readonly decidedAt: Date | null;
    readonly reason: string | null;
    readonly createdAt: Date;
}

/** What the worker last found for pages, kept on its row. */
export interface StoredPageFolders {
    readonly dirs: readonly {
        dir: string;
        folders: readonly PageFolderEntry[];
        error: string | null;
    }[];
    readonly repositories: readonly { repositoryId: string; folders: readonly PageFolderEntry[] }[];
}

/** The permissions `next` asks for that `approved` did not have. */
export function addedPermissions(
    approved: readonly PagePermission[],
    next: readonly PagePermission[],
): PagePermission[] {
    const had = new Set(approved.map(permissionKey));
    return next.filter((permission) => !had.has(permissionKey(permission)));
}

/** How many bytes a file weighs: its text as UTF-8, or its decoded base64. */
export function fileBytes(file: PageFile): number {
    return file.encoding === 'base64'
        ? Buffer.from(file.content, 'base64').length
        : Buffer.byteLength(file.content, 'utf8');
}

/**
 * The files of a page checked: an `index.html`, only text and image types, each text file as
 * text and each image in base64, at most `MAX_PAGE_FILES` files and `MAX_PAGE_BYTES` in all.
 * Returns their total size; throws `PageTooLarge` otherwise.
 */
export function checkPageFiles(files: readonly PageFile[]): number {
    if (files.length > MAX_PAGE_FILES) throw new PageTooLarge('A page may hold at most 100 files.');
    if (!files.some(({ path }) => path === 'index.html')) {
        throw new PageTooLarge('A page needs an index.html.');
    }
    let total = 0;
    for (const file of files) {
        const type = PAGE_FILE_TYPES[pageFileExtension(file.path)];
        if (!type) throw new PageTooLarge(`${file.path}: only text and images are kept.`);
        if (type.binary !== (file.encoding === 'base64')) {
            throw new PageTooLarge(`${file.path}: wrong encoding.`);
        }
        total += fileBytes(file);
    }
    if (total > MAX_PAGE_BYTES) throw new PageTooLarge();
    return total;
}
