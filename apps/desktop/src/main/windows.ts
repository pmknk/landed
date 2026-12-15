import { app, BrowserWindow, nativeTheme, session, shell } from 'electron';
import { join } from 'node:path';
import { log } from './log.js';

// The app's windows: the startup window (progress, errors, welcome), the setup checks, and the
// main window with the web app from the local API. Every window: context isolation, the
// Chromium sandbox, no Node in the page, navigation kept on its own origin, other links opened
// in the browser, no permission prompts.

const appDir = () => app.getAppPath();
const rendererFile = (name: string) => join(appDir(), 'renderer', name);
const preloadFile = (name: string) => join(appDir(), 'preload', name);
const iconFile = () => join(appDir(), 'resources', 'icon.png');

const background = () => (nativeTheme.shouldUseDarkColors ? '#0f1011' : '#ffffff');

function secure(prefs: Electron.WebPreferences): Electron.WebPreferences {
    return {
        ...prefs,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webviewTag: false,
        spellcheck: false,
    };
}

/** Opens http(s) links outside the app; nothing else. */
function openOutside(url: string): void {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
}

/** Keeps a window on `allowed` (a URL prefix); everything else opens in the browser. */
function confine(window: BrowserWindow, allowed: (url: string) => boolean): void {
    window.webContents.on('will-navigate', (event, url) => {
        if (allowed(url)) return;
        event.preventDefault();
        openOutside(url);
    });
    window.webContents.setWindowOpenHandler(({ url }) => {
        openOutside(url);
        return { action: 'deny' };
    });
}

let shellWindow: BrowserWindow | null = null;
let checksWindow: BrowserWindow | null = null;

const isAppFile = (url: string) =>
    url.startsWith('file://') && decodeURIComponent(new URL(url).pathname).includes('/renderer/');

/** The startup window (and the welcome and first setup checks in it). */
export function showShellWindow(): BrowserWindow {
    if (shellWindow !== null && !shellWindow.isDestroyed()) {
        shellWindow.show();
        return shellWindow;
    }
    shellWindow = new BrowserWindow({
        width: 640,
        height: 560,
        minWidth: 520,
        minHeight: 480,
        title: 'Landed',
        show: false,
        icon: iconFile(),
        backgroundColor: background(),
        autoHideMenuBar: true,
        webPreferences: secure({ preload: preloadFile('shell-preload.cjs') }),
    });
    confine(shellWindow, isAppFile);
    shellWindow.once('ready-to-show', () => shellWindow?.show());
    shellWindow.on('closed', () => {
        shellWindow = null;
    });
    void shellWindow.loadFile(rendererFile('startup.html'));
    return shellWindow;
}

export const currentShellWindow = (): BrowserWindow | null =>
    shellWindow !== null && !shellWindow.isDestroyed() ? shellWindow : null;

/** Resizes the startup window for the welcome (wider) or the progress (narrow). */
export function sizeShellWindow(kind: 'progress' | 'welcome' | 'checks'): void {
    const window = currentShellWindow();
    if (window === null) return;
    const [width, height] =
        kind === 'welcome' ? [960, 700] : kind === 'checks' ? [860, 780] : [640, 560];
    window.setSize(width, height, true);
    window.center();
}

/** The first setup checks, in the startup window. */
export function showFirstChecks(): void {
    const window = currentShellWindow();
    if (window === null) return;
    sizeShellWindow('checks');
    void window.loadFile(rendererFile('checks.html'), { query: { step: 'first' } });
}

export function closeShellWindow(): void {
    currentShellWindow()?.close();
}

/** The setup checks on their own (Settings → Desktop → Run checks). */
export function showChecksWindow(parent: BrowserWindow | null): void {
    if (checksWindow !== null && !checksWindow.isDestroyed()) {
        checksWindow.focus();
        return;
    }
    checksWindow = new BrowserWindow({
        width: 860,
        height: 780,
        title: 'Landed — Setup checks',
        parent: parent ?? undefined,
        show: false,
        icon: iconFile(),
        backgroundColor: background(),
        autoHideMenuBar: true,
        webPreferences: secure({ preload: preloadFile('shell-preload.cjs') }),
    });
    confine(checksWindow, isAppFile);
    checksWindow.once('ready-to-show', () => checksWindow?.show());
    checksWindow.on('closed', () => {
        checksWindow = null;
    });
    void checksWindow.loadFile(rendererFile('checks.html'));
}

export const closeChecksWindow = (): void => checksWindow?.close();

let mainWindow: BrowserWindow | null = null;

export const currentMainWindow = (): BrowserWindow | null =>
    mainWindow !== null && !mainWindow.isDestroyed() ? mainWindow : null;

export interface MainWindowOptions {
    readonly origin: string;
    /** Whether closing the window hides it (the tray keeps the app running). */
    readonly hideOnClose: () => boolean;
    /** Called when the web app lands on its sign-in page: the app signs in again. */
    readonly onSignInPage: () => void;
    readonly show: boolean;
}

/** The main window with the web app, at `origin`. */
export function openMainWindow(options: MainWindowOptions): BrowserWindow {
    const existing = currentMainWindow();
    if (existing !== null) {
        if (options.show) existing.show();
        return existing;
    }
    const window = new BrowserWindow({
        width: 1360,
        height: 860,
        minWidth: 760,
        minHeight: 520,
        title: 'Landed',
        show: false,
        icon: iconFile(),
        backgroundColor: background(),
        autoHideMenuBar: true,
        webPreferences: secure({
            preload: preloadFile('app-preload.cjs'),
            additionalArguments: [
                `--landed-desktop-version=${app.getVersion()}`,
                `--landed-desktop-platform=${process.platform}`,
            ],
        }),
    });
    mainWindow = window;
    const sameOrigin = (url: string) => {
        try {
            return new URL(url).origin === options.origin;
        } catch {
            return false;
        }
    };
    window.webContents.on('will-navigate', (event, url) => {
        if (sameOrigin(url)) return;
        event.preventDefault();
        openOutside(url);
    });
    // The web app opens a terminal in its own window: same origin, same bridge, same rules.
    window.webContents.setWindowOpenHandler(({ url }) => {
        if (sameOrigin(url)) {
            return {
                action: 'allow',
                overrideBrowserWindowOptions: {
                    autoHideMenuBar: true,
                    icon: iconFile(),
                    backgroundColor: background(),
                    webPreferences: secure({ preload: preloadFile('app-preload.cjs') }),
                },
            };
        }
        openOutside(url);
        return { action: 'deny' };
    });
    window.webContents.on('did-create-window', (child) => {
        child.webContents.on('will-navigate', (event, url) => {
            if (!sameOrigin(url)) {
                event.preventDefault();
                openOutside(url);
            }
        });
    });
    window.webContents.on('did-navigate-in-page', (_event, url) => {
        if (sameOrigin(url) && new URL(url).pathname === '/sign-in') options.onSignInPage();
    });
    window.webContents.on('did-navigate', (_event, url) => {
        if (sameOrigin(url) && new URL(url).pathname === '/sign-in') options.onSignInPage();
    });
    window.on('close', (event) => {
        if (options.hideOnClose()) {
            event.preventDefault();
            window.hide();
        }
    });
    window.on('closed', () => {
        mainWindow = null;
    });
    window.once('ready-to-show', () => {
        if (options.show) window.show();
    });
    void window.loadURL(`${options.origin}/`);
    log('Opened the main window.');
    return window;
}

/** No permission prompt from any page; only copying to the clipboard from the app itself. */
export function lockPermissions(origin: () => string): void {
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => {
        const fromApp = contents.getURL().startsWith(`${origin()}/`);
        callback(fromApp && permission === 'clipboard-sanitized-write');
    });
    session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
        return requestingOrigin === origin() && permission === 'clipboard-sanitized-write';
    });
}

/** Conductor windows by their path (`/conductor/FCA-12`): one window per session. */
const conductorWindows = new Map<string, BrowserWindow>();

/**
 * "Open in Conductor" (⌘J): Conductor in a window of its own on `path`, on the main window's
 * origin with the same bridge and navigation rules, or the window already showing it brought
 * forward. Closing it only closes the view: the session and its run go on.
 */
export function openConductorWindow(path: string): void {
    if (!/^\/conductor\/[A-Za-z0-9_-]{1,64}$/.test(path)) return;
    const main = currentMainWindow();
    if (main === null) return;
    const origin = new URL(main.webContents.getURL()).origin;
    const existing = conductorWindows.get(path);
    if (existing !== undefined && !existing.isDestroyed()) {
        existing.show();
        existing.focus();
        return;
    }
    const window = new BrowserWindow({
        width: 1440,
        height: 900,
        minWidth: 760,
        minHeight: 520,
        title: `Conductor — ${decodeURIComponent(path.slice('/conductor/'.length))}`,
        show: false,
        icon: iconFile(),
        backgroundColor: background(),
        autoHideMenuBar: true,
        webPreferences: secure({
            preload: preloadFile('app-preload.cjs'),
            additionalArguments: [
                `--landed-desktop-version=${app.getVersion()}`,
                `--landed-desktop-platform=${process.platform}`,
            ],
        }),
    });
    conductorWindows.set(path, window);
    window.webContents.on('will-navigate', (event, url) => {
        if (new URL(url).origin === origin) return;
        event.preventDefault();
        openOutside(url);
    });
    window.webContents.setWindowOpenHandler(({ url }) => {
        openOutside(url);
        return { action: 'deny' };
    });
    // The page names the session in its title; the window keeps "Conductor — KEY".
    window.on('page-title-updated', (event) => event.preventDefault());
    window.on('closed', () => conductorWindows.delete(path));
    window.once('ready-to-show', () => window.show());
    void window.loadURL(`${origin}${path}`);
    log(`Opened Conductor on ${path}.`);
}
