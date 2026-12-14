import { app, net, shell } from 'electron';
import electronUpdater from 'electron-updater';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { DesktopUpdateState } from '@landed/contracts';
import { log } from './log.js';
import { settings } from './store.js';

// Updates come from GitHub Releases (the release CI makes for a `desktop-v*` tag). The NSIS
// installer on Windows and the dmg/zip on macOS update themselves with electron-updater: the
// update downloads in the background and waits for "Restart to update". The AppImage and the
// Windows zip cannot: the app only says a newer version is out and links to the release.

const { autoUpdater } = electronUpdater;

export const RELEASES_URL = 'https://github.com/pmknk/landed/releases';
/** The latest published (not draft, not pre-release) release's files. */
const LATEST_DOWNLOAD = `${RELEASES_URL}/latest/download`;

/** Whether this build can install updates itself. */
export function selfUpdating(): boolean {
    if (!app.isPackaged) return false;
    if (process.platform === 'darwin') return true;
    if (process.platform === 'win32') {
        // Only the NSIS install has an uninstaller next to the app; the zip has none.
        return existsSync(join(dirname(process.execPath), `Uninstall ${app.getName()}.exe`));
    }
    return false;
}

/** `a` newer than `b` (plain x.y.z). */
function isNewer(a: string, b: string): boolean {
    const parse = (version: string) =>
        version
            .split(/[.-]/)
            .slice(0, 3)
            .map((part) => Number(part) || 0);
    const [left, right] = [parse(a), parse(b)];
    for (let i = 0; i < 3; i++) {
        if ((left[i] ?? 0) !== (right[i] ?? 0)) return (left[i] ?? 0) > (right[i] ?? 0);
    }
    return false;
}

class Updates extends EventEmitter<{ changed: [DesktopUpdateState] }> {
    private current: DesktopUpdateState = { state: 'idle' };
    private wired = false;
    /**
     * Stops the workers, the API and the database before the installer runs: their files live
     * in the install folder, and a running one would leave it half replaced (set by main.ts).
     */
    beforeInstall: () => Promise<void> = async () => undefined;
    private installing = false;

    get state(): DesktopUpdateState {
        return this.current;
    }

    private set(state: DesktopUpdateState): void {
        this.current = state;
        this.emit('changed', state);
    }

    private wire(): void {
        if (this.wired) return;
        this.wired = true;
        autoUpdater.setFeedURL({ provider: 'generic', url: LATEST_DOWNLOAD });
        autoUpdater.logger = { info: log, warn: log, error: log, debug: () => undefined };
        autoUpdater.on('checking-for-update', () => this.set({ state: 'checking' }));
        autoUpdater.on('update-not-available', () =>
            this.set({ state: 'latest', version: app.getVersion() }),
        );
        autoUpdater.on('update-available', (info) =>
            this.set({
                state: 'downloading',
                version: info.version,
                percent: 0,
                transferredMb: 0,
                totalMb: 0,
            }),
        );
        autoUpdater.on('download-progress', (progress) => {
            const version = this.current.state === 'downloading' ? this.current.version : '';
            this.set({
                state: 'downloading',
                version,
                percent: Math.round(progress.percent),
                transferredMb: Math.round(progress.transferred / 1e6),
                totalMb: Math.round(progress.total / 1e6),
            });
        });
        autoUpdater.on('update-downloaded', (info) =>
            this.set({ state: 'ready', version: info.version }),
        );
        autoUpdater.on('error', (error) => {
            log(`Update check failed: ${error.message}`);
            this.set({
                state: 'error',
                message: "Couldn't check for updates: github.com not reachable",
            });
        });
    }

    /** Checks now (and downloads, when the person lets it). */
    async check(): Promise<void> {
        if (!app.isPackaged) {
            this.set({ state: 'error', message: 'Updates are checked in the installed app only.' });
            return;
        }
        if (selfUpdating()) {
            this.wire();
            autoUpdater.autoDownload = settings().autoUpdate;
            autoUpdater.autoInstallOnAppQuit = true;
            await autoUpdater.checkForUpdates().catch(() => undefined);
            return;
        }
        await this.checkManually();
    }

    /** AppImage and zip: read the latest release's version, and link to it when newer. */
    private async checkManually(): Promise<void> {
        this.set({ state: 'checking' });
        const file =
            process.platform === 'linux'
                ? 'latest-linux.yml'
                : process.platform === 'darwin'
                  ? 'latest-mac.yml'
                  : 'latest.yml';
        try {
            const response = await net.fetch(`${LATEST_DOWNLOAD}/${file}`);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const version = /^version:\s*['"]?([^'"\s]+)/m.exec(await response.text())?.[1];
            if (!version) throw new Error('no version in the release');
            if (isNewer(version, app.getVersion())) {
                this.set({ state: 'manual', version, url: `${RELEASES_URL}/latest` });
            } else {
                this.set({ state: 'latest', version: app.getVersion() });
            }
        } catch (error) {
            log(`Update check failed: ${String(error)}`);
            this.set({
                state: 'error',
                message: "Couldn't check for updates: github.com not reachable",
            });
        }
    }

    /**
     * Installs the downloaded update: first everything Landed started is stopped (the
     * installer must find no process running from the install folder), then the installer runs
     * silently and Landed starts again.
     */
    async installAndRestart(): Promise<void> {
        if (this.current.state !== 'ready' || this.installing) return;
        this.installing = true;
        try {
            await this.beforeInstall();
        } catch (error) {
            log(`Stopping before the update failed: ${String(error)}`);
        }
        autoUpdater.quitAndInstall(true, true);
    }

    async openRelease(): Promise<void> {
        await shell.openExternal(this.current.state === 'manual' ? this.current.url : RELEASES_URL);
    }
}

export const updates = new Updates();
