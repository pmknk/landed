import type { SetupCheck } from '@landed/contracts';

// `window.landedShell`: the bridge of the app's own windows (startup, welcome, setup checks),
// loaded from the app's files. The web app has `window.landedDesktop` instead.

export type StartupStepId = 'database' | 'migrations' | 'api' | 'workers' | 'open';

export interface StartupStep {
    readonly id: StartupStepId;
    readonly status: 'pending' | 'running' | 'done' | 'failed';
    /** What it found, e.g. "embedded Postgres 17 · :54329"; or why it failed, short. */
    readonly detail: string;
    /** How long it took. */
    readonly ms: number | null;
}

export type StopStepId = 'workers' | 'api' | 'database';

/** A step of shutting down, as the startup window shows it while Landed quits. */
export interface StopStep {
    readonly id: StopStepId;
    readonly status: 'pending' | 'running' | 'done' | 'failed';
    readonly detail: string;
    readonly ms: number | null;
}

export interface StartupError {
    readonly step: StartupStepId;
    readonly title: string;
    readonly message: string;
    /** For a port another program holds: the next free one to offer. */
    readonly nextPort: number | null;
    /** Which port `nextPort` replaces: the database's or the app's (API and web app). */
    readonly nextPortFor: 'database' | 'app';
    /**
     * A process Landed itself started (left by an earlier run) holds the port: "Stop it and
     * retry" stops it. Never set for another program's process.
     */
    readonly canStopLeftover: boolean;
    /** The last lines of the failing part's log. */
    readonly logTail: readonly string[];
}

export interface WelcomeDefaults {
    readonly workspaceName: string;
    readonly yourName: string;
    readonly dataDir: string;
    readonly appPort: number;
    readonly databasePort: number;
}

export interface ShellState {
    readonly phase: 'starting' | 'error' | 'welcome' | 'creating' | 'stopping';
    readonly version: string;
    readonly platform: string;
    readonly steps: readonly StartupStep[];
    /** While quitting (`stopping`): workers, API, database. */
    readonly stopSteps: readonly StopStep[];
    readonly error: StartupError | null;
    readonly welcome: WelcomeDefaults | null;
    /** Why the welcome form was refused, in a line. */
    readonly welcomeError: string | null;
}

export interface WelcomeInput {
    readonly workspaceName: string;
    readonly yourName: string;
    readonly dataDir: string;
}

export interface LandedShellBridge {
    state(): Promise<ShellState>;
    onState(listener: (state: ShellState) => void): () => void;
    retry(): Promise<void>;
    /** Stops Landed's own leftover process that holds a port, then starts again. */
    stopLeftoverAndRetry(): Promise<void>;
    useDatabasePort(port: number): Promise<void>;
    useAppPort(port: number): Promise<void>;
    showLog(step: StartupStepId): Promise<void>;
    quit(): Promise<void>;
    chooseDataFolder(): Promise<string | null>;
    submitWelcome(input: WelcomeInput): Promise<void>;
    checks: {
        run(): Promise<readonly SetupCheck[]>;
        /** Asks first (native dialog); resolves with npm's exit code, or null when not confirmed. */
        installClaude(): Promise<number | null>;
        onInstallLine(listener: (line: string) => void): () => void;
        signIn(): Promise<boolean>;
        chooseClaude(): Promise<string | null>;
        openDocs(id: SetupCheck['id']): Promise<void>;
        /** Leaves the checks: opens Landed on first run, else closes the window. */
        done(): Promise<void>;
    };
}
