import type { Worker } from '../worker/worker.aggregate';

/**
 * Stores workers, found by their workspace and id or by the hash of their token. Each write
 * touches only the columns its change is about, so a heartbeat never writes back a token
 * that was replaced meanwhile.
 */
export interface WorkerRepository {
    /** Stores a new worker. */
    add(worker: Worker): Promise<void>;

    /** Writes the worker's token hash: the token it had stops working at once. */
    saveToken(worker: Worker): Promise<void>;

    /** Writes when the worker was last seen and the host it last told. */
    recordSeen(worker: Worker): Promise<void>;

    /** Writes the worker's settings: whether its machine's own skills are indexed. */
    saveSettings(worker: Worker): Promise<void>;

    /** Removes the worker; its token stops working. Removing a removed worker does nothing. */
    delete(worker: Worker): Promise<void>;

    /** The workspace's worker with this id; null when the workspace has none. */
    get(workspaceId: string, workerId: string): Promise<Worker | null>;

    /** The worker whose token has this hash; null when none has. */
    findByTokenHash(tokenHash: string): Promise<Worker | null>;

    /** The workspace's workers, newest first (then by id). */
    listByWorkspace(workspaceId: string): Promise<Worker[]>;
}
