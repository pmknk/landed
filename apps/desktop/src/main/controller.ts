import { app, BrowserWindow, shell } from 'electron';
import { randomBytes } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { userInfo } from 'node:os';
import { resolve } from 'node:path';
import type {
    ShellState,
    StartupError,
    StartupStep,
    StartupStepId,
    WelcomeInput,
} from '../shared/shell-bridge.js';
import { apiLog, apiOrigin, runMigrations, startApi, stopApi } from './api-server.js';
import {
    DatabaseStartError,
    databaseLog,
    databaseUrl,
    startDatabase,
    stopDatabase,
} from './database.js';
import { LocalApi } from './local-api.js';
import { log } from './log.js';
import { dataDir, databaseDir, setDataDir } from './paths.js';
import { nextFreePort } from './processes.js';
import { settings, updateSettings } from './store.js';
import { signInWindow } from './web-session.js';
import {
    closeShellWindow,
    openMainWindow,
    showFirstChecks,
    showShellWindow,
    sizeShellWindow,
} from './windows.js';
import { workers } from './workers.js';

// Starts the whole stack in order — database, migrations, API, local workers, the window — and
// tells the startup window how each step went. The first time, after the API is up, it shows
// the welcome form, then creates the local Owner, the workspace and worker-1 and shows the
// setup checks. Later runs sign the window in and open Landed directly.

/** The local Owner's sign-in name. The account has no usable password: only this app signs in. */
const OWNER_EMAIL = 'owner@landed.local';

const STEPS: readonly StartupStepId[] = ['database', 'migrations', 'api', 'workers', 'open'];

const LONGEST_NAME = 100;

/** The listeners of the startup state (the shell windows). */
type StateListener = (state: ShellState) => void;

class Controller {
    private steps: StartupStep[] = this.freshSteps();
    private phase: ShellState['phase'] = 'starting';
    private error: StartupError | null = null;
    private welcomeError: string | null = null;
    private listeners = new Set<StateListener>();
    private api: LocalApi | null = null;
    private apiRestarts = 0;
    /** The database folder was made by this run and holds no account yet. */
    private freshDatabase = false;
    /** Started hidden (at login): the window opens only when asked. */
    private hidden = false;
    quitting = false;

    private freshSteps(): StartupStep[] {
        return STEPS.map((id) => ({ id, status: 'pending', detail: '', ms: null }));
    }

    state(): ShellState {
        const current = settings();
        return {
            phase: this.phase,
            version: app.getVersion(),
            platform: process.platform,
            steps: this.steps,
            error: this.error,
            welcome:
                this.phase === 'welcome' || this.phase === 'creating'
                    ? {
                          workspaceName: 'My workspace',
                          yourName: this.defaultName(),
                          dataDir: dataDir(),
                          appPort: current.ports.app,
                          databasePort: current.ports.database,
                      }
                    : null,
            welcomeError: this.welcomeError,
        };
    }

    private defaultName(): string {
        try {
            const name = userInfo().username;
            return name.charAt(0).toUpperCase() + name.slice(1);
        } catch {
            return '';
        }
    }

    onState(listener: StateListener): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    private publish(): void {
        const state = this.state();
        for (const listener of this.listeners) listener(state);
    }

    private setStep(id: StartupStepId, change: Partial<StartupStep>): void {
        this.steps = this.steps.map((step) => (step.id === id ? { ...step, ...change } : step));
        this.publish();
    }

    /** Runs a step, timing it; its result's text is the step's detail. */
    private async step(id: StartupStepId, work: () => Promise<string>): Promise<void> {
        const started = Date.now();
        this.setStep(id, { status: 'running', detail: '' });
        const detail = await work();
        this.setStep(id, { status: 'done', detail, ms: Date.now() - started });
    }

    get origin(): string {
        return apiOrigin(settings().ports.app);
    }

    get localApi(): LocalApi | null {
        return this.api;
    }

    /** Starts everything; the startup window shows it (unless started hidden at login). */
    async start(options: { hidden: boolean }): Promise<void> {
        this.hidden = options.hidden;
        if (!this.hidden || settings().owner === null) showShellWindow();
        await this.run();
    }

    private async run(): Promise<void> {
        this.phase = 'starting';
        this.error = null;
        this.steps = this.freshSteps();
        this.publish();
        sizeShellWindow('progress');
        const current = settings();
        try {
            await this.startServices(current.owner === null);
        } catch {
            // The startup window shows the failure and its fix.
            return;
        }
        if (settings().owner === null) {
            this.phase = 'welcome';
            this.setStep('workers', { status: 'pending' });
            sizeShellWindow('welcome');
            this.publish();
            return;
        }
        await this.finishStart();
    }

    /** Database, migrations and API; a failure shows in the startup window and rethrows. */
    private async startServices(signup: boolean): Promise<void> {
        const current = settings();
        let id: StartupStepId = 'database';
        try {
            await this.step('database', async () => {
                const hadDatabase = existsSync(resolve(databaseDir(), 'PG_VERSION'));
                const { initialised } = await startDatabase(current.ports.database);
                if (!hadDatabase && initialised) this.freshDatabase = true;
                return `embedded Postgres 17 · :${current.ports.database}`;
            });
            id = 'migrations';
            await this.step('migrations', async () => {
                const contexts = await runMigrations(databaseUrl());
                return `${contexts} contexts up to date`;
            });
            id = 'api';
            await this.step('api', async () => {
                await this.startApiProcess(signup);
                return `127.0.0.1:${current.ports.app}`;
            });
        } catch (error) {
            await this.fail(id, error);
            throw error;
        }
    }

    private async startApiProcess(signup: boolean): Promise<void> {
        const current = settings();
        await startApi(
            {
                port: current.ports.app,
                host: current.lan ? '0.0.0.0' : '127.0.0.1',
                databaseUrl: databaseUrl(),
                signup,
            },
            (code) => void this.onApiCrash(code),
        );
        this.api = new LocalApi(current.ports.app);
    }

    /** The API stopped by itself: start it again (5 times at most in a row). */
    private async onApiCrash(code: number | null): Promise<void> {
        if (this.quitting) return;
        log(`The API stopped unexpectedly (code ${code ?? 'null'}).`);
        if (this.apiRestarts >= 5) return;
        this.apiRestarts += 1;
        await new Promise((resolve) => setTimeout(resolve, 2_000 * this.apiRestarts));
        try {
            await this.startApiProcess(settings().owner === null);
            this.apiRestarts = 0;
            log('The API runs again.');
        } catch (error) {
            log(`The API did not start again: ${String(error)}`);
        }
    }

    /** The stack is up and the Owner exists: sign in, start workers, open Landed. */
    private async finishStart(): Promise<void> {
        const current = settings();
        const owner = current.owner;
        if (owner === null || this.api === null) return;
        try {
            await this.step('workers', async () => {
                workers.connect(this.origin, this.api as LocalApi);
                workers.startAll();
                const names = current.workers
                    .filter((worker) => worker.settings.startWithLanded && !worker.stoppedByYou)
                    .map((worker) => worker.name);
                return names.length === 0 ? 'none set to start' : names.join(', ');
            });
            await this.step('open', async () => {
                await signInWindow(this.api as LocalApi, this.origin, owner.email);
                this.openApp();
                return '';
            });
        } catch (error) {
            await this.fail('open', error);
        }
    }

    /** Opens (or shows) the main window and closes the startup window. */
    openApp(show = !this.hidden): BrowserWindow {
        const window = openMainWindow({
            origin: this.origin,
            show,
            hideOnClose: () => !this.quitting && settings().keepInTray,
            onSignInPage: () => void this.signInAgain(),
        });
        window.webContents.once('did-finish-load', () => closeShellWindow());
        if (!show) closeShellWindow();
        return window;
    }

    /** Shows Landed (from the tray, a second launch, the dock). */
    show(): void {
        this.hidden = false;
        if (this.phase === 'starting' || this.phase === 'error' || settings().owner === null) {
            showShellWindow();
            return;
        }
        this.openApp(true).show();
    }

    private async signInAgain(): Promise<void> {
        const owner = settings().owner;
        if (owner === null || this.api === null) return;
        try {
            await signInWindow(this.api, this.origin, owner.email);
            await openMainWindow({
                origin: this.origin,
                show: true,
                hideOnClose: () => !this.quitting && settings().keepInTray,
                onSignInPage: () => undefined,
            }).loadURL(`${this.origin}/`);
        } catch (error) {
            log(`Could not sign in again: ${String(error)}`);
        }
    }

    private async fail(id: StartupStepId, error: unknown): Promise<void> {
        const message = error instanceof Error ? error.message : String(error);
        log(`Startup step ${id} failed: ${message}`);
        this.setStep(id, {
            status: 'failed',
            detail:
                error instanceof DatabaseStartError && error.portInUse
                    ? `port ${error.portInUse.port} in use`
                    : 'failed',
        });
        let title = 'Landed could not start';
        let text = message;
        let nextPort: number | null = null;
        if (error instanceof DatabaseStartError && error.portInUse !== null) {
            title = 'Database could not start';
            const { port, by } = error.portInUse;
            text = `Port ${port} is already used by another program${by ? ` (${by})` : ''}, probably a Postgres you installed yourself.`;
            nextPort = await nextFreePort(port + 1);
        } else if (id === 'database') {
            title = 'Database could not start';
        } else if (id === 'migrations') {
            title = 'The database could not be updated';
        } else if (id === 'api') {
            title = 'The API could not start';
        }
        const logTail = (
            id === 'database' ? databaseLog : id === 'open' || id === 'workers' ? apiLog : apiLog
        ).tail(8);
        this.error = { step: id, title, message: text, nextPort, logTail };
        this.phase = 'error';
        showShellWindow();
        sizeShellWindow('progress');
        this.publish();
    }

    /** "Try again": stops what started, then starts from the beginning. */
    async retry(): Promise<void> {
        await this.stopServices();
        await this.run();
    }

    /** "Use port N instead": remembers the database port, then tries again. */
    async useDatabasePort(port: number): Promise<void> {
        updateSettings((current) => ({ ...current, ports: { ...current.ports, database: port } }));
        log(`The database port is now ${port}.`);
        await this.retry();
    }

    async showLog(id: StartupStepId): Promise<void> {
        await shell.openPath((id === 'database' ? databaseLog : apiLog).path);
    }

    /** The welcome form: the Owner, the workspace, worker-1; then the setup checks. */
    async submitWelcome(input: WelcomeInput): Promise<void> {
        if (this.phase !== 'welcome') return;
        const workspaceName = input.workspaceName.trim();
        const yourName = input.yourName.trim();
        const folder = input.dataDir.trim();
        if (
            workspaceName === '' ||
            workspaceName.length > LONGEST_NAME ||
            yourName === '' ||
            yourName.length > LONGEST_NAME
        ) {
            this.welcomeError = 'Enter a workspace name and your name (up to 100 characters each).';
            this.publish();
            return;
        }
        this.welcomeError = null;
        this.phase = 'creating';
        this.publish();
        try {
            if (folder !== '' && resolve(folder) !== resolve(dataDir()))
                await this.moveFreshData(folder);
            const api = this.api;
            if (api === null) throw new Error('The API is not running.');
            await api.signUp(yourName, OWNER_EMAIL, randomBytes(32).toString('base64url'));
            const created = await api.createWorkspace(workspaceName);
            updateSettings((current) => ({
                ...current,
                owner: { email: OWNER_EMAIL, name: yourName },
                workspaceId: created.workspace.id,
            }));
            this.freshDatabase = false;
            log('Created the local Owner and the workspace.');
            // From now on nobody can create an account here.
            await stopApi();
            await this.startApiProcess(false);
            await (this.api as LocalApi).desktopSession(OWNER_EMAIL);
            workers.connect(this.origin, this.api as LocalApi);
            await workers.add(created.workspace.id, 'worker-1', 1, {
                allowTerminal: true,
                startWithLanded: true,
                pagesDirs: [],
            });
            this.setStep('workers', { status: 'done', detail: 'worker-1' });
            showFirstChecks();
        } catch (error) {
            log(`The welcome failed: ${String(error)}`);
            this.phase = 'welcome';
            this.welcomeError = `Landed could not create the workspace: ${error instanceof Error ? error.message : String(error)}`;
            this.publish();
        }
    }

    /** The person picked another data folder before any data: start the database there. */
    private async moveFreshData(folder: string): Promise<void> {
        await stopApi();
        await stopDatabase();
        if (this.freshDatabase && settings().owner === null) {
            rmSync(databaseDir(), { recursive: true, force: true });
        }
        setDataDir(folder);
        log(`The data folder is now ${folder}.`);
        this.freshDatabase = false;
        await this.startServices(true);
    }

    /** The first setup checks are done: open Landed. */
    async firstChecksDone(): Promise<void> {
        updateSettings((current) => ({ ...current, setupSeen: true }));
        this.setStep('open', { status: 'running' });
        const owner = settings().owner;
        if (owner === null || this.api === null) return;
        await signInWindow(this.api, this.origin, owner.email);
        this.hidden = false;
        this.openApp(true);
        this.setStep('open', { status: 'done' });
    }

    /** Restarts the API, e.g. to listen on another address. */
    async restartApi(): Promise<void> {
        await stopApi();
        await this.startApiProcess(settings().owner === null);
    }

    private async stopServices(): Promise<void> {
        await stopApi();
        await stopDatabase();
    }

    /** Everything stops: workers, API, database. */
    async shutdown(): Promise<void> {
        this.quitting = true;
        await workers.stopAll();
        await this.stopServices();
        log('Stopped.');
    }
}

export const controller = new Controller();
