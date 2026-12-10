import { z } from 'zod';

// Worker contracts shared by the web app, the API and the worker. A worker is a process the
// team runs on its own machine or in CI: it has the code, so Landed works through it. Schemas
// set no messages: every refusal is identified by its zod issue code, path and params.

export const WorkerId = z.uuid();
export type WorkerId = z.infer<typeof WorkerId>;

/** The longest worker name, counted after trimming. */
export const MAX_WORKER_NAME_LENGTH = 60;

export const WorkerName = z.string().trim().min(1).max(MAX_WORKER_NAME_LENGTH);

/**
 * A worker's status as the API sees it: `waiting` until it first says hello, `online` while
 * its heartbeats arrive, `offline` once `WORKER_OFFLINE_AFTER_SECONDS` pass without one.
 */
export const WorkerStatus = z.enum(['waiting', 'online', 'offline']);
export type WorkerStatus = z.infer<typeof WorkerStatus>;

/** How often a worker sends a heartbeat, in seconds (the hello answer repeats it). */
export const WORKER_HEARTBEAT_SECONDS = 30;
/** A worker is offline once this long passes without a heartbeat: three missed beats. */
export const WORKER_OFFLINE_AFTER_SECONDS = 3 * WORKER_HEARTBEAT_SECONDS;

/** What a worker tells about the machine it runs on. Free text, shown as is. */
export const WorkerHost = z.object({
    hostname: z.string().trim().min(1).max(255),
    /**
     * The worker's platform and architecture as Node.js names them (`process.platform`, then
     * `process.arch`): e.g. `darwin arm64`, `linux x64`, `win32 x64`. `workerPlatformOf` reads
     * the platform from it.
     */
    os: z.string().trim().min(1).max(100),
    /** The worker's own version. */
    version: z.string().trim().min(1).max(50),
});
export type WorkerHost = z.infer<typeof WorkerHost>;

/** The platforms a worker tells apart, e.g. to call its folder dialog Finder on macOS. */
export const WorkerPlatform = z.enum(['darwin', 'linux', 'win32']);
export type WorkerPlatform = z.infer<typeof WorkerPlatform>;

/** The worker's platform, from its last hello; null before one, or for another platform. */
export function workerPlatformOf(host: WorkerHost | null): WorkerPlatform | null {
    const first = host?.os.split(/\s+/)[0] ?? '';
    const parsed = WorkerPlatform.safeParse(first);
    return parsed.success ? parsed.data : null;
}

/** One worker of a workspace, as the web app lists it. Never carries its token. */
export const WorkerSummary = z.object({
    id: WorkerId,
    name: z.string(),
    status: WorkerStatus,
    /** ISO 8601; null until the first hello. */
    lastSeenAt: z.iso.datetime().nullable(),
    /** From the last hello; null until the first. */
    host: WorkerHost.nullable(),
    createdAt: z.iso.datetime(),
});
export type WorkerSummary = z.infer<typeof WorkerSummary>;

/** `GET /api/workspaces/:workspaceId/workers`, newest first. */
export const WorkerList = z.object({ workers: z.array(WorkerSummary) });
export type WorkerList = z.infer<typeof WorkerList>;

/** `POST /api/workspaces/:workspaceId/workers`. */
export const CreateWorkerInput = z.object({ name: WorkerName });
export type CreateWorkerInput = z.infer<typeof CreateWorkerInput>;

/**
 * A worker's token: shown once, when it is created or replaced, and stored by the API only as
 * a hash. `landed_wk_` and 43 base64url characters (32 random bytes).
 */
export const WorkerToken = z.string().regex(/^landed_wk_[A-Za-z0-9_-]{43}$/);
export type WorkerToken = z.infer<typeof WorkerToken>;

/** The `201` of creating a worker, and the `200` of replacing its token. */
export const IssuedWorkerToken = z.object({
    worker: WorkerSummary,
    token: WorkerToken,
});
export type IssuedWorkerToken = z.infer<typeof IssuedWorkerToken>;

/** `POST /api/worker-api/hello`, sent by the worker with `Authorization: Bearer <token>`. */
export const WorkerHello = z.object({ host: WorkerHost });
export type WorkerHello = z.infer<typeof WorkerHello>;

/** The answer to a hello: who the worker is, for its log, and how often to beat. */
export const WorkerHelloAnswer = z.object({
    workerId: WorkerId,
    workerName: z.string(),
    workspaceName: z.string(),
    heartbeatSeconds: z.number().int().positive(),
});
export type WorkerHelloAnswer = z.infer<typeof WorkerHelloAnswer>;

/** The codes the worker endpoints answer with besides the shared ones. */
export const WorkerErrorCode = z.enum(['WorkerNotFound', 'InvalidWorkerToken']);
export type WorkerErrorCode = z.infer<typeof WorkerErrorCode>;
