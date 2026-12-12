import type {
    PageRecord,
    PageVersionRecord,
    PageVersionStatus,
    StoredPageFolders,
} from '../page/page';

/** Where pages, their versions and the workers' page folders are kept. */
export interface PageStore {
    listByWorkspace(workspaceId: string): Promise<PageRecord[]>;
    get(workspaceId: string, pageId: string): Promise<PageRecord | null>;
    /** Pages whose copies come from this worker. */
    listByWorker(workerId: string): Promise<PageRecord[]>;
    /** Every page of a repository, whichever worker read it. */
    listByRepository(workspaceId: string, repositoryId: string): Promise<PageRecord[]>;
    insert(page: PageRecord): Promise<void>;
    update(page: PageRecord): Promise<void>;

    getVersion(pageId: string, number: number): Promise<PageVersionRecord | null>;
    insertVersion(version: PageVersionRecord): Promise<void>;
    setVersionStatus(
        pageId: string,
        number: number,
        status: PageVersionStatus,
        decision: { by: string | null; at: Date | null; reason: string | null },
    ): Promise<void>;
    /** The version waiting for approval, when one does. */
    pendingVersion(pageId: string): Promise<PageVersionRecord | null>;

    savePageFolders(workerId: string, folders: StoredPageFolders, at: Date): Promise<void>;
    pageFolders(workerId: string): Promise<{ folders: StoredPageFolders; at: Date } | null>;
}

/** What the worker context reads about repositories, which belong to the project context. */
export interface PageRepositories {
    /** The workspace's repositories, with each one's folder on each worker. */
    list(workspaceId: string): Promise<
        {
            id: string;
            key: string;
            mainBranch: string;
            locations: { workerId: string; folder: string }[];
        }[]
    >;
}

/** Signs and checks the short-lived addresses a frame loads a page version from. */
export interface PageFrameTokens {
    sign(pageId: string, version: number, expiresAt: Date): string;
    /** The page and version a token is for, while it has not expired; null otherwise. */
    verify(token: string, now: Date): { pageId: string; version: number } | null;
}
