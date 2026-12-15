import type { FolderPick } from '../run/test-run.schema';

// Landed Desktop's bridge between the web app in its window and the app's main process:
// `window.landedDesktop`, exposed by the desktop app's preload (context isolation on). The web
// app is in desktop mode exactly when it is there. Types only: the main process checks every
// value it gets, and the web app never sees a token or a secret through it.

/** The lowest and highest number of identical local workers "Add local worker" adds at once. */
export const LOCAL_WORKER_BATCH = { min: 1, max: 4 } as const;

/** A local worker's name: lowercase letters, digits and dashes, starting with a letter or digit. */
export const LOCAL_WORKER_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** How a local worker runs. Changing one restarts a running worker. */
export interface LocalWorkerSettings {
    /** `--allow-terminal`: Owners and Admins can open a shell on it from Landed. */
    readonly allowTerminal: boolean;
    /** Starts when the app opens, stops when it quits. */
    readonly startWithLanded: boolean;
    /** `--pages-dir` folders on this computer. */
    readonly pagesDirs: readonly string[];
}

/** Where a local worker's process is. */
export type LocalWorkerState =
    | 'starting'
    | 'running'
    | 'stopping'
    | 'stopped'
    | 'paused'
    | 'crashed';

/** The job a local worker is on, as it told the app (no inputs, no secrets). */
export interface LocalWorkerJob {
    readonly id: string;
    readonly kind: string;
    /** `MED-1`; the test run's key for a test run. */
    readonly key: string;
    /** The block's title, e.g. "Write code". */
    readonly title: string;
    /** ISO 8601. */
    readonly startedAt: string;
}

/** One worker Landed Desktop runs on this computer. */
export interface LocalWorker {
    readonly name: string;
    /** Its id in the workspace; null while it is being created. */
    readonly workerId: string | null;
    readonly state: LocalWorkerState;
    readonly pid: number | null;
    /** ISO 8601: when its process started; null while it does not run. */
    readonly startedAt: string | null;
    /** ISO 8601: when it last stopped; null if it never did. */
    readonly stoppedAt: string | null;
    /** Who stopped it last: the person, the app quitting, pausing, or a crash. */
    readonly stoppedBy: 'you' | 'quit' | 'pause' | 'crash' | null;
    /** Why it stopped right after its start, in a line; null when it did not. */
    readonly lastError: string | null;
    /** How often it was restarted after a crash since the app started. */
    readonly restarts: number;
    readonly job: LocalWorkerJob | null;
    /** ISO 8601: when its last job ended. */
    readonly lastJobAt: string | null;
    /** Percent of one core over the last sample; null when unknown. */
    readonly cpu: number | null;
    /** Resident memory in MB; null when unknown. */
    readonly memoryMb: number | null;
    /** Its `LANDED_HOME`: tickets and run folders. */
    readonly runFolder: string;
    readonly logFile: string;
    readonly settings: LocalWorkerSettings;
}

/** "Add local worker": `count` workers named `name`, then the next free names. */
export interface AddLocalWorkersInput {
    readonly name: string;
    readonly count: number;
    readonly settings: LocalWorkerSettings;
}

/** What the app knows about this computer and itself. */
export interface DesktopInfo {
    readonly version: string;
    readonly platform: 'darwin' | 'win32' | 'linux';
    readonly arch: string;
    /** E.g. "MacBook Pro" where known, else the host name. */
    readonly machine: string;
    readonly cores: number;
    readonly memoryGb: number;
    readonly dataDir: string;
    readonly logsDir: string;
    readonly ports: { readonly app: number; readonly database: number };
    /** Whether other computers on the network may reach Landed, and at which address. */
    readonly lan: { readonly enabled: boolean; readonly address: string | null };
    readonly startAtLogin: boolean;
    readonly keepInTray: boolean;
    readonly autoUpdate: boolean;
    /** False for builds that cannot update themselves (AppImage, the Windows zip). */
    readonly selfUpdating: boolean;
    readonly releasesUrl: string;
}

/** Preferences the Desktop settings change. */
export interface DesktopPreferences {
    readonly startAtLogin?: boolean;
    readonly keepInTray?: boolean;
    readonly autoUpdate?: boolean;
}

/** Where updates are. */
export type DesktopUpdateState =
    | { readonly state: 'idle' }
    | { readonly state: 'checking' }
    | { readonly state: 'latest'; readonly version: string }
    | {
          readonly state: 'downloading';
          readonly version: string;
          readonly percent: number;
          readonly transferredMb: number;
          readonly totalMb: number;
      }
    | { readonly state: 'ready'; readonly version: string }
    /** A newer version for a build that cannot update itself: download it from the release. */
    | { readonly state: 'manual'; readonly version: string; readonly url: string }
    | { readonly state: 'error'; readonly message: string };

/** One tool the local workers need, as the setup checks found it. */
export interface SetupCheck {
    readonly id: 'claude' | 'git' | 'gh' | 'npx' | 'node';
    readonly required: boolean;
    readonly status: 'ok' | 'missing' | 'warn';
    /** One line of what was found, e.g. "claude 2.1.4 at /usr/local/bin/claude". */
    readonly found: string;
    /** For Claude Code: whether it is signed in, and how (never an email or a key). */
    readonly signedIn?: boolean | null;
}

/**
 * The secrets of this computer's workers (`landed secret`, the worker's own file): its path and
 * the names that are set. A value is never sent back. `error` when the file cannot be used.
 */
export interface WorkerSecretsInfo {
    readonly path: string;
    readonly names: readonly string[];
    readonly error: string | null;
}

/** What the app tells the web app happened. */
export type DesktopEvent =
    | { readonly type: 'workers'; readonly workers: readonly LocalWorker[] }
    | { readonly type: 'update'; readonly update: DesktopUpdateState }
    | { readonly type: 'info'; readonly info: DesktopInfo };

/** `window.landedDesktop`. */
export interface LandedDesktopBridge {
    readonly version: string;
    readonly platform: 'darwin' | 'win32' | 'linux';
    info(): Promise<DesktopInfo>;
    setPreferences(preferences: DesktopPreferences): Promise<DesktopInfo>;
    /** Asks for confirmation in a native dialog, then restarts the API on the new ports. */
    setPorts(ports: { readonly app: number; readonly database: number }): Promise<DesktopInfo>;
    /** Turning it on asks first (a native warning), then listens on every address. */
    setLanAccess(enabled: boolean): Promise<DesktopInfo>;
    openFolder(kind: 'data' | 'logs'): Promise<void>;
    /** Opens the setup checks window. */
    openSetupChecks(): Promise<void>;
    /**
     * Opens Conductor in a window of its own on `path` (`/conductor/FCA-12`), or brings the one
     * already showing it forward; closing the window does not stop the run. Absent on older
     * versions of Landed Desktop.
     */
    openConductorWindow?(path: string): Promise<void>;
    setupChecks(): Promise<readonly SetupCheck[]>;
    /** The native folder dialog on this computer; null when cancelled. */
    chooseFolder(options?: { readonly title?: string }): Promise<string | null>;
    /** The native folder dialog, then what Git says about the folder, like a worker's pick. */
    pickRepositoryFolder(): Promise<FolderPick>;
    workers: {
        list(): Promise<readonly LocalWorker[]>;
        suggestName(): Promise<string>;
        add(input: AddLocalWorkersInput): Promise<readonly LocalWorker[]>;
        start(name: string): Promise<void>;
        stop(name: string): Promise<void>;
        restart(name: string): Promise<void>;
        remove(name: string): Promise<void>;
        update(name: string, settings: LocalWorkerSettings): Promise<void>;
        /** The last lines of its log (secret values are masked before they are written). */
        log(name: string): Promise<readonly string[]>;
        openLog(name: string): Promise<void>;
        pauseAll(): Promise<void>;
        resumeAll(): Promise<void>;
    };
    /** The local workers' secrets, kept by `landed secret` (values go in, never come out). */
    workerSecrets: {
        list(): Promise<WorkerSecretsInfo>;
        set(name: string, value: string): Promise<WorkerSecretsInfo>;
        unset(name: string): Promise<WorkerSecretsInfo>;
    };
    updates: {
        state(): Promise<DesktopUpdateState>;
        check(): Promise<void>;
        restart(): Promise<void>;
        openRelease(): Promise<void>;
    };
    /** Calls `listener` with every event; returns the function that stops it. */
    onEvent(listener: (event: DesktopEvent) => void): () => void;
}
