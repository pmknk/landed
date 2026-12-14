import { app } from 'electron';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Where Landed Desktop keeps things. Its own settings are always in Electron's userData folder
// (macOS ~/Library/Application Support/Landed, Windows %APPDATA%\Landed, Linux ~/.config/Landed);
// the data — database, workers' run folders — is in the data folder, the same folder unless
// the person picked another one on the welcome screen (`location.json` remembers it). Logs are
// in Electron's logs folder (macOS ~/Library/Logs/Landed, elsewhere <userData>/logs).

export const APP_NAME = 'Landed';

/** Sets the app's name and folders; call before `ready`. `LANDED_DESKTOP_USER_DATA` overrides. */
export function configurePaths(): void {
    app.setName(APP_NAME);
    const override = process.env['LANDED_DESKTOP_USER_DATA']?.trim();
    const userData = override ? resolve(override) : join(app.getPath('appData'), APP_NAME);
    app.setPath('userData', userData);
    if (override) app.setAppLogsPath(join(userData, 'logs'));
    else app.setAppLogsPath();
    mkdirSync(userData, { recursive: true });
    mkdirSync(logsDir(), { recursive: true });
}

export const userDataDir = (): string => app.getPath('userData');
export const logsDir = (): string => app.getPath('logs');

const locationFile = () => join(userDataDir(), 'location.json');

/** The data folder: the one picked at first run, else the userData folder. */
export function dataDir(): string {
    try {
        const stored = JSON.parse(readFileSync(locationFile(), 'utf8')) as { dataDir?: unknown };
        if (typeof stored.dataDir === 'string' && stored.dataDir !== '') return stored.dataDir;
    } catch {
        // No location.json: the default.
    }
    return userDataDir();
}

/** Remembers another data folder (only before any data is in the current one). */
export function setDataDir(dir: string): void {
    mkdirSync(dir, { recursive: true });
    writeFileSync(locationFile(), `${JSON.stringify({ dataDir: resolve(dir) }, null, 4)}\n`);
}

export const databaseDir = (): string => join(dataDir(), 'db');
export const workersDir = (): string => join(dataDir(), 'workers');

/** Whether the database folder was initialised. */
export const databaseExists = (): boolean => existsSync(join(databaseDir(), 'PG_VERSION'));
