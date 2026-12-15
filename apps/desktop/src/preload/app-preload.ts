import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopEvent, LandedDesktopBridge } from '@landed/contracts';

// `window.landedDesktop` for the web app in Landed Desktop's window: a fixed set of calls to the
// main process, which checks the page's origin and every argument. Nothing else of Electron or
// Node reaches the page.

const argument = (name: string): string =>
    process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? '';

const call =
    <T>(channel: string) =>
    (...args: unknown[]): Promise<T> =>
        ipcRenderer.invoke(`desktop:${channel}`, ...args) as Promise<T>;

const platform = argument('landed-desktop-platform');

const bridge: LandedDesktopBridge = {
    version: argument('landed-desktop-version'),
    platform: platform === 'darwin' || platform === 'win32' ? platform : 'linux',
    info: call('info'),
    setPreferences: call('setPreferences'),
    setPorts: call('setPorts'),
    setLanAccess: call('setLanAccess'),
    openFolder: call('openFolder'),
    openSetupChecks: call('openSetupChecks'),
    openConductorWindow: call('openConductorWindow'),
    setupChecks: call('setupChecks'),
    chooseFolder: call('chooseFolder'),
    pickRepositoryFolder: call('pickRepositoryFolder'),
    workers: {
        list: call('workers.list'),
        suggestName: call('workers.suggestName'),
        add: call('workers.add'),
        start: call('workers.start'),
        stop: call('workers.stop'),
        restart: call('workers.restart'),
        remove: call('workers.remove'),
        update: call('workers.update'),
        log: call('workers.log'),
        openLog: call('workers.openLog'),
        pauseAll: call('workers.pauseAll'),
        resumeAll: call('workers.resumeAll'),
    },
    workerSecrets: {
        list: call('workerSecrets.list'),
        set: call('workerSecrets.set'),
        unset: call('workerSecrets.unset'),
    },
    updates: {
        state: call('updates.state'),
        check: call('updates.check'),
        restart: call('updates.restart'),
        openRelease: call('updates.openRelease'),
    },
    onEvent(listener) {
        const handler = (_event: Electron.IpcRendererEvent, payload: DesktopEvent) =>
            listener(payload);
        ipcRenderer.on('desktop:event', handler);
        return () => {
            ipcRenderer.removeListener('desktop:event', handler);
        };
    },
};

contextBridge.exposeInMainWorld('landedDesktop', bridge);
