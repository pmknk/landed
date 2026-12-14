// @landed/web-workers: what the app's routes may import from the workers package — the
// Workers page, the workspace home's worker blocks (ADR 0017), and the worker entity.
export { WorkersPage, type WorkersPageProps } from './pages/workers';
export { WorkerPage, WorkerTab, workerPagePath, type WorkerPageProps } from './pages/worker';
export { useWorkerNavigation, type WorkerNavigationOptions } from './widgets/worker-navigation';
export { TerminalWindowPage, type TerminalWindowPageProps } from './pages/terminal-window';
export {
    HomeWorkers,
    NoWorkerConnected,
    type HomeWorkersProps,
    type NoWorkerConnectedProps,
} from './widgets/home-workers';
export {
    anyOnline,
    isOnline,
    workerQueries,
    WorkerStatusBadge,
    type WorkerStatusBadgeProps,
} from './entities/worker';
export { WORKERS_PATH } from './shared/config/workers-path';
export { WORKERS_NAMESPACE, workersMessages } from './shared/i18n/workers-messages';
export { DesktopSettingsSection } from './widgets/desktop-settings';
export { localWorkerIds, useLocalWorkers } from './entities/local-worker';
