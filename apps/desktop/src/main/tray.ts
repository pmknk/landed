import { app, Menu, nativeImage, Tray } from 'electron';
import { join } from 'node:path';
import { controller } from './controller.js';
import { updates } from './updates.js';
import { workers } from './workers.js';

// The menu bar (macOS) or system tray icon: Landed keeps running there with the window closed,
// so workers keep taking jobs. Green dot while workers run, amber while paused.

let tray: Tray | null = null;
/** What the menu last showed: it is built again only when that changes (not on every CPU sample). */
let shown = '';

const trayIcon = (kind: 'idle' | 'running' | 'paused') => {
    const dir = join(app.getAppPath(), 'resources', 'tray');
    if (process.platform === 'darwin') {
        const image = nativeImage.createFromPath(join(dir, 'trayTemplate.png'));
        image.setTemplateImage(true);
        return image;
    }
    return nativeImage.createFromPath(join(dir, kind === 'idle' ? 'tray.png' : `tray-${kind}.png`));
};

function build(): void {
    if (tray === null) return;
    const list = workers.list();
    const running = list.filter(
        (worker) => worker.state === 'running' || worker.state === 'starting',
    );
    const jobs = list.filter((worker) => worker.job !== null).length;
    const paused = workers.paused;
    const signature = JSON.stringify([
        paused,
        list.map((worker) => [worker.name, worker.state, worker.job?.key, worker.job?.title]),
    ]);
    if (signature === shown) return;
    shown = signature;
    const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
    const menu = Menu.buildFromTemplate([
        { label: 'Open Landed', accelerator: 'CmdOrCtrl+O', click: () => controller.show() },
        { type: 'separator' },
        {
            label: `${plural(running.length, 'worker')} running · ${plural(jobs, 'job')}`,
            enabled: false,
        },
        ...list.map((worker) => ({
            label: `${worker.name}   ${worker.job ? `${worker.job.key} · ${worker.job.title}` : worker.state === 'running' ? 'idle' : worker.state}`,
            enabled: false,
        })),
        paused
            ? { label: 'Resume workers', click: () => workers.resumeAll() }
            : {
                  label: 'Pause all workers',
                  enabled: running.length > 0,
                  click: () => void workers.pauseAll(),
              },
        { type: 'separator' },
        { label: 'Check for updates…', click: () => void updates.check() },
        { type: 'separator' },
        { label: 'Quit Landed', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() },
    ]);
    tray.setContextMenu(menu);
    tray.setToolTip(`Landed — ${plural(running.length, 'worker')} running`);
    tray.setImage(trayIcon(paused ? 'paused' : running.length > 0 ? 'running' : 'idle'));
}

/** While Landed quits: one disabled "Shutting down…" line, so it does not look hung. */
export function showTrayShuttingDown(): void {
    if (tray === null) return;
    workers.off('changed', build);
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Shutting down…', enabled: false }]));
    tray.setToolTip('Landed — shutting down…');
}

export function createTray(): void {
    if (tray !== null) return;
    tray = new Tray(trayIcon('idle'));
    tray.on('click', () => {
        if (process.platform !== 'darwin') controller.show();
    });
    workers.on('changed', build);
    build();
}
