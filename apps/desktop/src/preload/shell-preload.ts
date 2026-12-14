import { contextBridge, ipcRenderer } from 'electron';
import type { LandedShellBridge, ShellState } from '../shared/shell-bridge';

// `window.landedShell` for the app's own pages (startup, welcome, setup checks).

const call =
    <T>(channel: string) =>
    (...args: unknown[]): Promise<T> =>
        ipcRenderer.invoke(`shell:${channel}`, ...args) as Promise<T>;

function listen<T>(channel: string, listener: (value: T) => void): () => void {
    const handler = (_event: Electron.IpcRendererEvent, value: T) => listener(value);
    ipcRenderer.on(channel, handler);
    return () => {
        ipcRenderer.removeListener(channel, handler);
    };
}

const bridge: LandedShellBridge = {
    state: call('state'),
    onState: (listener) => listen<ShellState>('shell:state', listener),
    retry: call('retry'),
    stopLeftoverAndRetry: call('stopLeftoverAndRetry'),
    useDatabasePort: call('useDatabasePort'),
    useAppPort: call('useAppPort'),
    showLog: call('showLog'),
    quit: call('quit'),
    chooseDataFolder: call('chooseDataFolder'),
    submitWelcome: call('submitWelcome'),
    checks: {
        run: call('checks.run'),
        installClaude: call('checks.installClaude'),
        onInstallLine: (listener) => listen<string>('shell:installLine', listener),
        signIn: call('checks.signIn'),
        chooseClaude: call('checks.chooseClaude'),
        openDocs: call('checks.openDocs'),
        done: call('checks.done'),
    },
};

contextBridge.exposeInMainWorld('landedShell', bridge);
