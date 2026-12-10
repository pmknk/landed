import type { Repository } from '../repository/repository.aggregate';

/** Stores a workspace's repositories. A key is unique in its workspace. */
export interface RepositoryStore {
    /** Stores a new repository; throws `RepositoryKeyTaken` when another has its key. */
    add(repository: Repository): Promise<void>;

    /**
     * Writes the repository's settings if the stored one is still at `expectedVersion`; throws
     * `ConcurrencyError` when it is not, `RepositoryKeyTaken` when another has its key.
     */
    save(repository: Repository, expectedVersion: number): Promise<void>;

    /** Removes the repository. Removing a removed one does nothing. */
    delete(repository: Repository): Promise<void>;

    /** The workspace's repository with this id; null when the workspace has none. */
    get(workspaceId: string, repositoryId: string): Promise<Repository | null>;

    /** The workspace's repositories, by key. */
    listByWorkspace(workspaceId: string): Promise<Repository[]>;
}
