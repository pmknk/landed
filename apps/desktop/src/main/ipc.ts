import {
    app,
    BrowserWindow,
    dialog,
    ipcMain,
    shell,
    webContents,
    type IpcMainInvokeEvent,
} from 'electron';
import { cpus, hostname, totalmem } from 'node:os';
import type { DesktopEvent, DesktopInfo, SetupCheck } from '@landed/contracts';
import { controller } from './controller.js';
import { INSTALL_DOCS, installClaudeCode, openClaudeSignIn, runSetupChecks } from './checks.js';
import { chooseFolder, pickRepositoryFolder } from './folders.js';
import { lanAddress } from './lan.js';
import { log, mainLog } from './log.js';
import { dataDir, logsDir } from './paths.js';
import { settings, updateSettings } from './store.js';
import { RELEASES_URL, selfUpdating, updates } from './updates.js';
import * as check from './validate.js';
import {
    closeChecksWindow,
    currentMainWindow,
    openConductorWindow,
    showChecksWindow,
} from './windows.js';
import { listWorkerSecrets, setWorkerSecret, unsetWorkerSecret } from './worker-secrets.js';
import { workers } from './workers.js';

// The IPC behind both bridges. `desktop:*` answers only the web app's own frames (its origin,
// top frame); `shell:*` only the app's own pages. Every argument is checked (validate.ts).

function senderUrl(event: IpcMainInvokeEvent): URL | null {
    try {
        return event.senderFrame ? new URL(event.senderFrame.url) : null;
    } catch {
        return null;
    }
}

function fromApp(event: IpcMainInvokeEvent): void {
    const url = senderUrl(event);
    if (
        url === null ||
        url.origin !== controller.origin ||
        event.senderFrame !== event.sender.mainFrame
    ) {
        throw new Error('Not allowed.');
    }
}

function fromShell(event: IpcMainInvokeEvent): void {
    const url = senderUrl(event);
    if (
        url === null ||
        url.protocol !== 'file:' ||
        !decodeURIComponent(url.pathname).includes('/renderer/')
    ) {
        throw new Error('Not allowed.');
    }
}

const appHandle = (
    channel: string,
    handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown,
) =>
    ipcMain.handle(`desktop:${channel}`, (event, ...args) => {
        fromApp(event);
        return handler(event, ...args);
    });

const shellHandle = (
    channel: string,
    handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown,
) =>
    ipcMain.handle(`shell:${channel}`, (event, ...args) => {
        fromShell(event);
        return handler(event, ...args);
    });

const windowOf = (event: IpcMainInvokeEvent) => BrowserWindow.fromWebContents(event.sender);

export function desktopInfo(): DesktopInfo {
    const current = settings();
    const platform =
        process.platform === 'darwin' || process.platform === 'win32' ? process.platform : 'linux';
    return {
        version: app.getVersion(),
        platform,
        arch: process.arch,
        machine: hostname(),
        cores: cpus().length,
        memoryGb: Math.round(totalmem() / 1024 ** 3),
        dataDir: dataDir(),
        logsDir: logsDir(),
        ports: current.ports,
        lan: { enabled: current.lan, address: lanAddress() },
        startAtLogin: current.startAtLogin,
        keepInTray: current.keepInTray,
        autoUpdate: current.autoUpdate,
        selfUpdating: selfUpdating(),
        releasesUrl: RELEASES_URL,
    };
}

/** Sends an event to every window of the web app. */
export function broadcast(event: DesktopEvent): void {
    for (const contents of webContents.getAllWebContents()) {
        try {
            if (new URL(contents.getURL()).origin === controller.origin)
                contents.send('desktop:event', event);
        } catch {
            // A page without a URL yet.
        }
    }
}

function workspaceId(): string {
    const id = settings().workspaceId;
    if (id === null) throw new Error('Landed has no workspace yet.');
    return id;
}

/** A worker action, with a plain message instead of a stack when it fails. */
async function workerAction<T>(work: () => Promise<T> | T): Promise<T> {
    try {
        return await work();
    } catch (error) {
        log(`Local worker action failed: ${String(error)}`);
        throw error instanceof Error ? new Error(error.message) : error;
    }
}

function applyLoginItem(startAtLogin: boolean): void {
    if (process.platform === 'linux') return;
    app.setLoginItemSettings({ openAtLogin: startAtLogin, args: ['--hidden'] });
}

export function registerIpc(): void {
    // ---- the web app (window.landedDesktop) ----
    appHandle('info', () => desktopInfo());
    appHandle('setPreferences', (_event, value) => {
        const change = check.preferences(value);
        const next = updateSettings((current) => ({ ...current, ...change }));
        if (change.startAtLogin !== undefined) applyLoginItem(next.startAtLogin);
        broadcast({ type: 'info', info: desktopInfo() });
        return desktopInfo();
    });
    appHandle('setPorts', async (event, value) => {
        const record =
            typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
        const ports = { app: check.port(record['app']), database: check.port(record['database']) };
        if (ports.app === ports.database) throw new Error('The two ports must differ.');
        const window = windowOf(event);
        const options = {
            type: 'question' as const,
            buttons: ['Restart Landed', 'Cancel'],
            defaultId: 0,
            cancelId: 1,
            message: 'Restart Landed to use the new ports?',
            detail: `App and API on ${ports.app}, database on ${ports.database}. Running jobs stop and resume from their last finished step.`,
        };
        const answer = window
            ? await dialog.showMessageBox(window, options)
            : await dialog.showMessageBox(options);
        if (answer.response !== 0) return desktopInfo();
        updateSettings((current) => ({ ...current, ports }));
        app.relaunch();
        app.quit();
        return desktopInfo();
    });
    appHandle('setLanAccess', async (event, value) => {
        const enabled = check.bool(value, 'network access');
        if (enabled === settings().lan) return desktopInfo();
        if (enabled) {
            const address = lanAddress() ?? 'this computer’s address';
            const window = windowOf(event);
            const options = {
                type: 'warning' as const,
                buttons: ['Allow network access', 'Cancel'],
                defaultId: 1,
                cancelId: 1,
                message: 'Allow access from your network?',
                detail: `Landed will also listen on ${address}:${settings().ports.app}. Anyone on this network who gets a worker token can run jobs here and read code on this computer. Use it only on a home or office network you trust, not on public Wi-Fi.`,
            };
            const answer = window
                ? await dialog.showMessageBox(window, options)
                : await dialog.showMessageBox(options);
            if (answer.response !== 0) return desktopInfo();
        }
        updateSettings((current) => ({ ...current, lan: enabled }));
        log(
            enabled
                ? 'Network access on: the API listens on every address.'
                : 'Network access off.',
        );
        await controller.restartApi();
        broadcast({ type: 'info', info: desktopInfo() });
        return desktopInfo();
    });
    appHandle('openFolder', async (_event, kind) => {
        if (kind !== 'data' && kind !== 'logs') throw new check.InvalidInput('folder');
        await shell.openPath(kind === 'data' ? dataDir() : logsDir());
    });
    appHandle('openSetupChecks', (event) => showChecksWindow(windowOf(event)));
    appHandle('openConductorWindow', (_event, path) => {
        if (typeof path === 'string') openConductorWindow(path);
    });
    appHandle('setupChecks', () => runSetupChecks());
    appHandle('chooseFolder', (event, options) => {
        const title =
            typeof options === 'object' &&
            options !== null &&
            typeof (options as { title?: unknown }).title === 'string'
                ? check.text((options as { title: string }).title, 'title', 200)
                : 'Choose a folder';
        return chooseFolder(windowOf(event), title);
    });
    appHandle('pickRepositoryFolder', (event) => pickRepositoryFolder(windowOf(event)));
    appHandle('workers.list', () => workers.list());
    appHandle('workers.suggestName', () => workers.suggestName());
    appHandle('workers.add', (_event, value) =>
        workerAction(async () => {
            const input = check.addWorkersInput(value);
            await workers.add(workspaceId(), input.name, input.count, input.settings);
            return workers.list();
        }),
    );
    appHandle('workers.start', (_event, name) =>
        workerAction(() => workers.start(check.workerName(name))),
    );
    appHandle('workers.stop', (_event, name) =>
        workerAction(() => workers.stop(check.workerName(name), 'you')),
    );
    appHandle('workers.restart', (_event, name) =>
        workerAction(() => workers.restart(check.workerName(name))),
    );
    appHandle('workers.remove', async (event, name) => {
        const worker = check.workerName(name);
        const window = windowOf(event);
        const options = {
            type: 'warning' as const,
            buttons: ['Remove worker', 'Cancel'],
            defaultId: 1,
            cancelId: 1,
            message: `Remove ${worker}?`,
            detail: 'It stops, leaves the workspace and its token is deleted. Its run folder stays on this computer.',
        };
        const answer = window
            ? await dialog.showMessageBox(window, options)
            : await dialog.showMessageBox(options);
        if (answer.response !== 0) return;
        await workerAction(() => workers.remove(workspaceId(), worker));
    });
    appHandle('workers.update', (_event, name, value) =>
        workerAction(() => workers.update(check.workerName(name), check.workerSettings(value))),
    );
    appHandle('workers.log', (_event, name) => workers.logTail(check.workerName(name)));
    appHandle('workers.openLog', async (_event, name) => {
        await shell.openPath(workers.logPath(check.workerName(name)));
    });
    appHandle('workers.pauseAll', () => workers.pauseAll());
    appHandle('workers.resumeAll', () => workers.resumeAll());
    appHandle('workerSecrets.list', () => listWorkerSecrets());
    appHandle('workerSecrets.set', (_event, name, value) =>
        setWorkerSecret(check.secretName(name), check.secretValue(value)),
    );
    appHandle('workerSecrets.unset', (_event, name) => unsetWorkerSecret(check.secretName(name)));
    appHandle('updates.state', () => updates.state);
    appHandle('updates.check', () => updates.check());
    appHandle('updates.restart', () => updates.installAndRestart());
    appHandle('updates.openRelease', () => updates.openRelease());

    // ---- the app's own windows (window.landedShell) ----
    shellHandle('state', () => controller.state());
    shellHandle('retry', () => controller.retry());
    shellHandle('stopLeftoverAndRetry', () => controller.stopLeftoverAndRetry());
    shellHandle('useDatabasePort', (_event, value) =>
        controller.useDatabasePort(check.port(value)),
    );
    shellHandle('useAppPort', (_event, value) => controller.useAppPort(check.port(value)));
    shellHandle('showLog', (_event, step) => {
        const id = check.text(step, 'step', 20);
        if (!['database', 'migrations', 'api', 'workers', 'open'].includes(id))
            throw new check.InvalidInput('step');
        return controller.showLog(id as 'database');
    });
    shellHandle('quit', () => app.quit());
    shellHandle('chooseDataFolder', (event) =>
        chooseFolder(windowOf(event), 'Where your data lives'),
    );
    shellHandle('submitWelcome', (_event, value) => {
        const record =
            typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
        const dataFolder = check.text(record['dataDir'] ?? '', 'data folder', 4096);
        return controller.submitWelcome({
            workspaceName: check.text(record['workspaceName'], 'workspace name', 200),
            yourName: check.text(record['yourName'], 'name', 200),
            dataDir: dataFolder === '' ? '' : check.folderPath(dataFolder),
        });
    });
    shellHandle('checks.run', () => runSetupChecks());
    shellHandle('checks.installClaude', async (event) => {
        const window = windowOf(event);
        const options = {
            type: 'question' as const,
            buttons: ['Install', 'Cancel'],
            defaultId: 0,
            cancelId: 1,
            message: 'Install Claude Code?',
            detail: 'Landed runs “npm install -g @anthropic-ai/claude-code” with its bundled Node, into its own tools folder, and shows the output.',
        };
        const answer = window
            ? await dialog.showMessageBox(window, options)
            : await dialog.showMessageBox(options);
        if (answer.response !== 0) return null;
        return installClaudeCode((line) => event.sender.send('shell:installLine', line));
    });
    shellHandle('checks.signIn', () => openClaudeSignIn());
    shellHandle('checks.chooseClaude', async (event) => {
        const window = windowOf(event);
        const options: Electron.OpenDialogOptions = {
            title: 'Choose the claude file',
            properties: ['openFile'],
        };
        const result = window
            ? await dialog.showOpenDialog(window, options)
            : await dialog.showOpenDialog(options);
        const file = result.canceled ? null : (result.filePaths[0] ?? null);
        if (file !== null)
            updateSettings((current) => ({ ...current, claudePath: check.folderPath(file) }));
        return file;
    });
    shellHandle('checks.openDocs', async (_event, id) => {
        const key = check.text(id, 'check', 20) as SetupCheck['id'];
        const url = INSTALL_DOCS[key];
        if (url === undefined) throw new check.InvalidInput('check');
        await shell.openExternal(url);
    });
    shellHandle('checks.done', async (event) => {
        if (currentMainWindow() === null) {
            // The first checks, in the startup window: open Landed.
            await controller.firstChecksDone();
        } else {
            BrowserWindow.fromWebContents(event.sender)?.close();
            closeChecksWindow();
        }
    });

    // Push the shell state to the app's own windows.
    controller.onState((state) => {
        for (const contents of webContents.getAllWebContents()) {
            if (contents.getURL().startsWith('file:')) contents.send('shell:state', state);
        }
    });
    mainLog.write('app', 'IPC ready.');
}
