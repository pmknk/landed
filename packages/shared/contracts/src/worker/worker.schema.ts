import { z } from 'zod';

// Worker contracts shared by the web app, the API and the worker. A worker is a process the
// team runs on its own machine or in CI: it has the code, so Landed works through it. Schemas
// set no messages: every refusal is identified by its zod issue code, path and params.

/**
 * How the worker's `claude` signs in: an API key (or a cloud provider), billed per token; a
 * Claude subscription login (Pro/Max), not billed per token; or not known.
 */
export const ClaudeAuthMode = z.enum(['apiKey', 'subscription', 'unknown']);
export type ClaudeAuthMode = z.infer<typeof ClaudeAuthMode>;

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
    /** The names of the secrets it has (`landed secret set`), never their values. */
    secretNames: z.array(z.string()).default([]),
    /** Whether `gh` is installed and signed in to GitHub on it. */
    githubCli: z.boolean().default(false),
    /**
     * Whether Landed shows this machine's personal Claude Code skills (`~/.claude/skills`) on
     * the Skills page: off until an Owner, an Admin or the person who added the worker turns it
     * on. Only their names, descriptions and file lists are indexed; files are read when opened.
     */
    showGlobalSkills: z.boolean().default(false),
    /** Who added the worker; null for one added before this was kept. */
    createdBy: z.uuid().nullable().default(null),
    /**
     * Whether the worker was started with `--allow-terminal` (or `LANDED_ALLOW_TERMINAL=1`), as
     * it last told: only then can its owner, an Owner or an Admin open a terminal on it.
     */
    terminal: z.boolean().default(false),
    /** How its `claude` signs in, as it last told. */
    claudeAuth: ClaudeAuthMode.default('unknown'),
    createdAt: z.iso.datetime(),
});
export type WorkerSummary = z.infer<typeof WorkerSummary>;

/** `GET /api/workspaces/:workspaceId/workers`, newest first. */
export const WorkerList = z.object({ workers: z.array(WorkerSummary) });
export type WorkerList = z.infer<typeof WorkerList>;

/**
 * `PATCH /api/workspaces/:workspaceId/workers/:workerId`: its settings. Only an Owner, an Admin
 * or the person who added it may change them (`403` `NotAllowedToEditWorker`).
 */
export const UpdateWorkerInput = z.object({ showGlobalSkills: z.boolean() });
export type UpdateWorkerInput = z.infer<typeof UpdateWorkerInput>;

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

/** How many secret names a worker reports, at most. */
export const MAX_WORKER_SECRET_NAMES = 200;

/**
 * What a worker can do besides its repositories: the names of its secrets (never a value) and
 * whether `gh` is signed in. Jobs that name no worker are claimed by the workers that have what
 * they need.
 */
const SecretNameList = z
    .array(
        z
            .string()
            .max(100)
            .regex(/^[A-Z][A-Z0-9_]*$/),
    )
    .max(MAX_WORKER_SECRET_NAMES);

export const WorkerAbilities = z.object({
    secretNames: SecretNameList,
    githubCli: z.boolean(),
    /** Whether it was started with `--allow-terminal`: off unless the machine's owner says so. */
    terminal: z.boolean().default(false),
    /** How its `claude` signs in (API key or subscription login), as the worker found at start. */
    claudeAuth: ClaudeAuthMode.default('unknown'),
});
export type WorkerAbilities = z.infer<typeof WorkerAbilities>;

/** Abilities as a worker tells them: each one only when it read it again. */
const ToldAbilities = z.object({
    secretNames: SecretNameList.optional(),
    githubCli: z.boolean().optional(),
    terminal: z.boolean().optional(),
    claudeAuth: ClaudeAuthMode.optional(),
});

/** `POST /api/worker-api/hello`, sent by the worker with `Authorization: Bearer <token>`. */
export const WorkerHello = z.object({ host: WorkerHost }).extend(ToldAbilities.shape);
export type WorkerHello = z.infer<typeof WorkerHello>;

/**
 * `POST /api/worker-api/heartbeat`: still connected; with its abilities when it read them again
 * (a secret set or unset since).
 */
export const WorkerHeartbeat = ToldAbilities.default({});
export type WorkerHeartbeat = z.infer<typeof WorkerHeartbeat>;

/** The answer to a hello: who the worker is, for its log, and how often to beat. */
export const WorkerHelloAnswer = z.object({
    workerId: WorkerId,
    workerName: z.string(),
    workspaceName: z.string(),
    heartbeatSeconds: z.number().int().positive(),
});
export type WorkerHelloAnswer = z.infer<typeof WorkerHelloAnswer>;

/** The codes the worker endpoints answer with besides the shared ones. */
export const WorkerErrorCode = z.enum([
    'WorkerNotFound',
    'InvalidWorkerToken',
    'NotAllowedToEditWorker',
    'NotAllowedToUseTerminal',
    'TerminalOff',
    'TerminalUnavailable',
    'TerminalSessionNotFound',
    'TerminalOpenFailed',
]);
export type WorkerErrorCode = z.infer<typeof WorkerErrorCode>;
