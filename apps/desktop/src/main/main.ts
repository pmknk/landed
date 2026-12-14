import { app, BrowserWindow, dialog } from 'electron';
import { controller } from './controller.js';
import { broadcast, desktopInfo, registerIpc } from './ipc.js';
import { log, pruneLogs } from './log.js';
import { configurePaths, dataDir, logsDir } from './paths.js';
import { loadShellPath } from './runtime.js';
import { loadSecrets, settings } from './store.js';
import { createTray, showTrayShuttingDown } from './tray.js';
import { updates } from './updates.js';
import { lockPermissions } from './windows.js';
import { workers } from './workers.js';

// Landed Desktop's main process: one instance per user, the stack started in order
// (controller.ts), the tray, and a quit that asks while jobs run, then stops the workers, the
// API and the database before the app exits.

configurePaths();

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', () => {
        // Opened again while this one still shuts down: start again once it is down, so the
        // second launch is not lost (and never meets a half-stopped Landed).
        if (controller.quitting) {
            relaunchWhenDown = true;
            log('Opened again while shutting down: Landed starts again once it is down.');
        }
        controller.show();
    });
    void main();
}

async function main(): Promise<void> {
    await app.whenReady();
    pruneLogs();
    setInterval(pruneLogs, 6 * 60 * 60 * 1000).unref();
    log(
        `Landed ${app.getVersion()} starting (${process.platform} ${process.arch}); data in ${dataDir()}, logs in ${logsDir()}.`,
    );
    await loadSecrets();
    await loadShellPath();
    lockPermissions(() => controller.origin);
    registerIpc();
    createTray();
    workers.on('changed', () => broadcast({ type: 'workers', workers: workers.list() }));
    updates.on('changed', (update) => broadcast({ type: 'update', update }));
    const hidden =
        process.argv.includes('--hidden') ||
        (process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin);
    await controller.start({ hidden });
    broadcast({ type: 'info', info: desktopInfo() });
    if (settings().autoUpdate) {
        setTimeout(() => void updates.check(), 10_000).unref();
        setInterval(() => void updates.check(), 6 * 60 * 60 * 1000).unref();
    }
}

app.on('activate', () => controller.show());

// With the tray, closing every window keeps Landed running.
app.on('window-all-closed', () => {
    if (!settings().keepInTray) app.quit();
});

let shutDown = false;
let asking = false;
let quitWhenIdle = false;
let relaunchWhenDown = false;

/** Quit goes through even if a step hangs: every step has its own limit, this is the last one. */
const SHUTDOWN_DEADLINE_MS = 30_000;

/** Smoke runs only: answers the "jobs are running" question without a dialog (`wait` | `quit`). */
const presetQuitAnswer = process.env['LANDED_DESKTOP_QUIT_ANSWER'];

/** "N jobs are running": wait for them, or quit anyway. */
async function confirmQuit(): Promise<boolean> {
    const jobs = workers.runningJobs();
    if (jobs.length === 0) return true;
    if (presetQuitAnswer === 'quit') return true;
    if (presetQuitAnswer === 'wait') return false;
    const names = jobs
        .map(({ worker, job }) => `${job.key} · ${job.title} on ${worker}`)
        .join(', ');
    const answer = await dialog.showMessageBox({
        type: 'question',
        buttons: ['Wait for them', 'Quit anyway'],
        defaultId: 0,
        cancelId: 0,
        message: `${jobs.length} job${jobs.length === 1 ? ' is' : 's are'} running`,
        detail: `Quitting stops ${names}. They resume from the last finished step when you open Landed again.`,
        checkboxLabel: 'Quit when they finish',
        checkboxChecked: false,
    });
    if (answer.response === 1) return true;
    if (answer.checkboxChecked && !quitWhenIdle) {
        quitWhenIdle = true;
        const watch = () => {
            if (workers.runningJobs().length === 0) {
                workers.off('changed', watch);
                app.quit();
            }
        };
        workers.on('changed', watch);
    }
    return false;
}

// Before an update's installer runs, everything Landed started is stopped, and the quit that
// follows goes straight through (no "jobs are running" question: the person chose to update).
updates.beforeInstall = async () => {
    log('Installing an update: stopping workers, the API and the database first.');
    controller.quitting = true;
    await controller.shutdown();
    shutDown = true;
};

app.on('before-quit', (event) => {
    if (shutDown) return;
    event.preventDefault();
    if (asking) return;
    asking = true;
    void (async () => {
        const quit =
            quitWhenIdle && workers.runningJobs().length === 0 ? true : await confirmQuit();
        asking = false;
        if (!quit) return;
        controller.quitting = true;
        log('Quitting: stopping workers, the API and the database.');
        // The windows go at once and the tray says "Shutting down…"; the small startup window
        // shows each step when a window was open, so it never looks hung.
        const visible = BrowserWindow.getAllWindows().some((window) => window.isVisible());
        for (const window of BrowserWindow.getAllWindows()) window.hide();
        showTrayShuttingDown();
        const deadline = new Promise<void>((resolve) =>
            setTimeout(() => {
                log(`Shutdown took longer than ${SHUTDOWN_DEADLINE_MS / 1000} s: quitting anyway.`);
                resolve();
            }, SHUTDOWN_DEADLINE_MS).unref(),
        );
        await Promise.race([
            controller
                .shutdown({ show: visible })
                .catch((error: unknown) => log(`Shutdown failed: ${String(error)}`)),
            deadline,
        ]);
        shutDown = true;
        if (relaunchWhenDown) app.relaunch();
        app.quit();
    })();
});
