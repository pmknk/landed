import type { LocalWorker, LocalWorkerSettings, WorkerSummary } from '@landed/contracts';
import { Badge, Button, Switch, type BadgeProps } from '@landed/design-system';
import { useDesktopBridge } from '@landed/web-shell';
import {
    ChevronRight,
    Folder,
    Laptop,
    Pause,
    Play,
    RotateCw,
    ScrollText,
    Settings,
    Square,
    X,
} from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { relativeTime, useNow } from '../../../entities/worker';
import { shortDuration, useDesktopInfo } from '../../../entities/local-worker';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';
import { WorkerLogDrawer } from './WorkerLogDrawer';

/** How the state reads: running is "Idle" while it waits for a job. */
type Shown = 'starting' | 'running' | 'idle' | 'stopping' | 'stopped' | 'paused' | 'crashed';

const LOOK: Record<Shown, Pick<BadgeProps, 'variant' | 'dot'>> = {
    starting: { variant: 'info', dot: 'waiting' },
    running: { variant: 'ok', dot: 'live' },
    idle: { variant: 'neutral', dot: true },
    stopping: { variant: 'neutral', dot: 'waiting' },
    stopped: { variant: 'neutral', dot: true },
    paused: { variant: 'warn', dot: true },
    crashed: { variant: 'err', dot: true },
};

const DOT: Record<Shown, string> = {
    starting: 'border-[1.5px] border-dashed border-link',
    running: 'bg-ok',
    idle: 'bg-ok',
    stopping: 'border-[1.5px] border-faint',
    stopped: 'border-[1.5px] border-faint',
    paused: 'bg-warn',
    crashed: 'bg-err',
};

const shownOf = (worker: LocalWorker): Shown =>
    worker.state === 'running' ? (worker.job ? 'running' : 'idle') : worker.state;

/** Which of the workspace's workers are these local ones, for "New". */
export interface LocalWorkersSectionProps {
    readonly workers: readonly LocalWorker[];
    /** The workspace's workers, to tell a new one ("New" until it said hello). */
    readonly summaries: readonly WorkerSummary[];
    /** Names added in this visit of the page. */
    readonly added: ReadonlySet<string>;
}

/**
 * Landed Desktop's "On this computer": each worker Landed runs here, with its state, uptime,
 * current job, CPU and memory, Stop/Start, Restart, its live log, and its settings (terminal,
 * start with Landed, pages folders, run folder, remove). "Pause all" stops them until resumed.
 */
export function LocalWorkersSection({ workers, added }: LocalWorkersSectionProps) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const bridge = useDesktopBridge();
    const info = useDesktopInfo();
    const headingId = useId();
    const [open, setOpen] = useState<string | null>(null);
    const [logOf, setLogOf] = useState<string | null>(null);
    const running = workers.filter((worker) => worker.state === 'running').length;
    const paused = workers.some((worker) => worker.state === 'paused');

    return (
        <section
            aria-labelledby={headingId}
            className="flex flex-col overflow-hidden rounded-box border border-line bg-background"
        >
            <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
                <Laptop aria-hidden="true" className="size-4 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                    <h2 id={headingId} className="text-h3">
                        {t('local.heading')}
                    </h2>
                    {info && (
                        <p className="text-small text-muted-foreground">
                            {t('local.managed', {
                                running,
                                count: workers.length,
                                machine: info.machine,
                                cores: info.cores,
                                memory: info.memoryGb,
                            })}
                        </p>
                    )}
                </div>
                {bridge &&
                    (paused ? (
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => void bridge.workers.resumeAll()}
                        >
                            <Play aria-hidden="true" />
                            {t('local.resumeAll')}
                        </Button>
                    ) : (
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={running === 0}
                            onClick={() => void bridge.workers.pauseAll()}
                        >
                            <Pause aria-hidden="true" />
                            {t('local.pauseAll')}
                        </Button>
                    ))}
            </header>
            {workers.length === 0 ? (
                <p className="px-4 py-6 text-muted-foreground">{t('local.empty')}</p>
            ) : (
                <ul className="flex flex-col">
                    {workers.map((worker) => (
                        <LocalWorkerRow
                            key={worker.name}
                            worker={worker}
                            isNew={added.has(worker.name)}
                            open={open === worker.name}
                            onToggle={() =>
                                setOpen((current) => (current === worker.name ? null : worker.name))
                            }
                            logOpen={logOf === worker.name}
                            onLog={() =>
                                setLogOf((current) =>
                                    current === worker.name ? null : worker.name,
                                )
                            }
                        />
                    ))}
                </ul>
            )}
            {logOf !== null && (
                // Room under the list, so the drawer never hides the last worker.
                <div aria-hidden="true" className="h-[17rem]" />
            )}
            {logOf !== null && (
                <WorkerLogDrawer
                    name={logOf}
                    worker={workers.find((worker) => worker.name === logOf)}
                    onClose={() => setLogOf(null)}
                />
            )}
        </section>
    );
}

function Meter({
    label,
    value,
    percent,
}: {
    readonly label: string;
    readonly value: string;
    readonly percent: number;
}) {
    return (
        <div className="flex w-[5.75rem] flex-col gap-1">
            <div className="flex items-baseline justify-between gap-2 text-small">
                <span className="text-muted-foreground">{label}</span>
                <span className="font-mono text-mono-sm whitespace-nowrap text-text-2">
                    {value}
                </span>
            </div>
            <span aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-muted-bg">
                <span
                    className="block h-full rounded-full bg-primary transition-[width] duration-500"
                    style={{ width: `${Math.min(100, Math.max(2, percent))}%` }}
                />
            </span>
        </div>
    );
}

function LocalWorkerRow({
    worker,
    isNew,
    open,
    onToggle,
    logOpen,
    onLog,
}: {
    readonly worker: LocalWorker;
    readonly isNew: boolean;
    readonly open: boolean;
    readonly onToggle: () => void;
    readonly logOpen: boolean;
    readonly onLog: () => void;
}) {
    const { t, i18n } = useTranslation(WORKERS_NAMESPACE);
    const bridge = useDesktopBridge();
    const now = useNow(1_000);
    const panelId = useId();
    const shown = shownOf(worker);
    const live =
        worker.state === 'running' || worker.state === 'starting' || worker.state === 'stopping';
    const when = (iso: string | null) =>
        iso === null ? '' : relativeTime(iso, now, i18n.language);
    const [failure, setFailure] = useState<string | null>(null);

    const act = (work: () => Promise<void> | undefined) => {
        setFailure(null);
        void work()?.catch((error: unknown) =>
            setFailure(
                t('local.failed', {
                    message:
                        error instanceof Error
                            ? error.message.replace(
                                  /^Error invoking remote method '[^']+': (Error: )?/,
                                  '',
                              )
                            : '',
                }),
            ),
        );
    };

    let jobLine: string;
    let detailLine: string;
    if (worker.job !== null) {
        jobLine = t('local.job', { key: worker.job.key, title: worker.job.title });
        detailLine = [
            t('local.jobFor', { duration: shortDuration(now - Date.parse(worker.job.startedAt)) }),
            worker.startedAt
                ? t('local.up', { duration: shortDuration(now - Date.parse(worker.startedAt)) })
                : '',
            worker.settings.allowTerminal ? t('local.terminalAllowed') : '',
        ]
            .filter(Boolean)
            .join(' · ');
    } else if (live) {
        jobLine = t('local.waiting');
        detailLine = [
            worker.startedAt
                ? t('local.up', { duration: shortDuration(now - Date.parse(worker.startedAt)) })
                : '',
            worker.lastJobAt ? t('local.lastJob', { when: when(worker.lastJobAt) }) : '',
            worker.settings.allowTerminal ? t('local.terminalAllowed') : '',
        ]
            .filter(Boolean)
            .join(' · ');
    } else {
        jobLine = t('local.noJob');
        const stopped =
            worker.stoppedBy === 'you'
                ? t('local.stoppedByYou', { when: when(worker.stoppedAt) })
                : worker.stoppedBy === 'pause'
                  ? t('local.stoppedPaused', { when: when(worker.stoppedAt) })
                  : worker.stoppedBy === 'crash'
                    ? t('local.stoppedCrash', { when: when(worker.stoppedAt) })
                    : worker.stoppedAt
                      ? t('local.stoppedQuit', { when: when(worker.stoppedAt) })
                      : '';
        detailLine = [stopped, worker.settings.startWithLanded ? '' : t('local.notWithLanded')]
            .filter(Boolean)
            .join(' · ');
    }

    return (
        <li className={`border-t border-line first:border-t-0 ${logOpen ? 'bg-info-deep' : ''}`}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={panelId}
                    aria-label={t('local.expand', { name: worker.name })}
                    onClick={onToggle}
                    className="inline-flex size-6 items-center justify-center rounded-ctl text-muted-foreground hover:bg-muted-bg focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
                >
                    <ChevronRight
                        aria-hidden="true"
                        className={`size-3.5 transition-transform ${open ? 'rotate-90' : ''}`}
                    />
                </button>
                <span className="flex w-[7rem] min-w-0 items-center gap-2">
                    <span
                        aria-hidden="true"
                        className={`size-2 shrink-0 rounded-full ${DOT[shown]}`}
                    />
                    <span className="truncate font-mono font-semibold">{worker.name}</span>
                </span>
                <span className="w-[5.75rem]">
                    <Badge {...LOOK[shown]}>{t(`local.state.${shown}`)}</Badge>
                </span>
                <div className="flex min-w-[10rem] flex-1 flex-col">
                    <span className="flex items-center gap-2 truncate">
                        {worker.job !== null && (
                            <span className="rounded-sm bg-tile-3 px-1 font-mono text-[0.6875rem] font-bold text-tile-3-text">
                                {worker.job.key}
                            </span>
                        )}
                        <span className="truncate">
                            {worker.job !== null ? worker.job.title : jobLine}
                        </span>
                        {isNew && <Badge variant="ok">{t('local.new')}</Badge>}
                    </span>
                    <span className="truncate text-small text-muted-foreground">{detailLine}</span>
                </div>
                {live && worker.cpu !== null && worker.memoryMb !== null && (
                    <div className="flex gap-3">
                        <Meter
                            label={t('local.cpu')}
                            value={`${worker.cpu}%`}
                            percent={worker.cpu}
                        />
                        <Meter
                            label={t('local.memory')}
                            value={t('local.memoryValue', { mb: worker.memoryMb })}
                            percent={(worker.memoryMb / 1536) * 100}
                        />
                    </div>
                )}
                <div className="flex items-center gap-1.5">
                    {bridge &&
                        (live ? (
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => act(() => bridge.workers.stop(worker.name))}
                            >
                                <Square aria-hidden="true" />
                                {t('local.stop')}
                            </Button>
                        ) : (
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => act(() => bridge.workers.start(worker.name))}
                            >
                                <Play aria-hidden="true" />
                                {t('local.start')}
                            </Button>
                        ))}
                    {bridge && live && (
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => act(() => bridge.workers.restart(worker.name))}
                        >
                            <RotateCw aria-hidden="true" />
                            {t('local.restart')}
                        </Button>
                    )}
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        aria-pressed={logOpen}
                        aria-label={t('local.logFor', { name: worker.name })}
                        className={logOpen ? 'border-info-line bg-info-bg text-info-text' : ''}
                        onClick={onLog}
                    >
                        <ScrollText aria-hidden="true" />
                        {t('local.log')}
                    </Button>
                    <Button
                        type="button"
                        variant="secondary"
                        size="icon"
                        aria-label={t('local.settingsFor', { name: worker.name })}
                        aria-expanded={open}
                        aria-controls={panelId}
                        onClick={onToggle}
                    >
                        <Settings aria-hidden="true" />
                    </Button>
                </div>
            </div>
            {worker.state === 'crashed' && worker.lastError && (
                <div
                    role="alert"
                    className="mx-4 mb-3 rounded-box border border-err-line bg-err-bg px-3 py-2 text-err-text"
                >
                    <p className="font-semibold">
                        {t('local.crashedTitle', { name: worker.name })}
                    </p>
                    <p className="text-text-2">{worker.lastError}</p>
                </div>
            )}
            {failure && (
                <p role="alert" className="px-4 pb-2 text-small text-err-text">
                    {failure}
                </p>
            )}
            <div id={panelId} hidden={!open}>
                {open && <LocalWorkerSettingsPanel worker={worker} />}
            </div>
        </li>
    );
}

function LocalWorkerSettingsPanel({ worker }: { readonly worker: LocalWorker }) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const bridge = useDesktopBridge();
    const terminalId = useId();
    const startId = useId();
    const save = (change: Partial<LocalWorkerSettings>) =>
        void bridge?.workers.update(worker.name, { ...worker.settings, ...change });
    const addFolder = async () => {
        const folder = await bridge?.chooseFolder({ title: t('local.pagesFolders') });
        if (folder && !worker.settings.pagesDirs.includes(folder)) {
            save({ pagesDirs: [...worker.settings.pagesDirs, folder] });
        }
    };
    return (
        <div className="mx-4 mb-4 flex flex-col gap-4 rounded-box border border-line bg-surface px-4 py-4">
            <div className="grid gap-5 sm:grid-cols-3">
                <div className="flex gap-3">
                    <Switch
                        id={terminalId}
                        checked={worker.settings.allowTerminal}
                        onChange={(event) => save({ allowTerminal: event.target.checked })}
                        aria-describedby={`${terminalId}-hint`}
                    />
                    <div>
                        <label htmlFor={terminalId} className="font-semibold">
                            {t('local.allowTerminal')}
                        </label>
                        <p id={`${terminalId}-hint`} className="text-small text-muted-foreground">
                            {t('local.allowTerminalHint')}
                        </p>
                    </div>
                </div>
                <div className="flex gap-3">
                    <Switch
                        id={startId}
                        checked={worker.settings.startWithLanded}
                        onChange={(event) => save({ startWithLanded: event.target.checked })}
                        aria-describedby={`${startId}-hint`}
                    />
                    <div>
                        <label htmlFor={startId} className="font-semibold">
                            {t('local.startWithLanded')}
                        </label>
                        <p id={`${startId}-hint`} className="text-small text-muted-foreground">
                            {t('local.startWithLandedHint')}
                        </p>
                    </div>
                </div>
                <div className="flex flex-col gap-1.5">
                    <span className="font-semibold">{t('local.pagesFolders')}</span>
                    {worker.settings.pagesDirs.length === 0 ? (
                        <span className="text-small text-muted-foreground">
                            {t('local.noPagesFolders')}
                        </span>
                    ) : (
                        <ul className="flex flex-col gap-1">
                            {worker.settings.pagesDirs.map((dir) => (
                                <li key={dir} className="flex items-center gap-1.5">
                                    <Folder
                                        aria-hidden="true"
                                        className="size-3.5 shrink-0 text-muted-foreground"
                                    />
                                    <span
                                        className="min-w-0 flex-1 truncate font-mono text-mono-sm"
                                        title={dir}
                                    >
                                        {dir}
                                    </span>
                                    <button
                                        type="button"
                                        aria-label={t('local.removeFolder', { folder: dir })}
                                        onClick={() =>
                                            save({
                                                pagesDirs: worker.settings.pagesDirs.filter(
                                                    (other) => other !== dir,
                                                ),
                                            })
                                        }
                                        className="inline-flex size-6 items-center justify-center rounded-ctl text-muted-foreground hover:bg-muted-bg"
                                    >
                                        <X aria-hidden="true" className="size-3" />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    <Button
                        type="button"
                        variant="link"
                        size="sm"
                        className="self-start"
                        onClick={() => void addFolder()}
                    >
                        {t('local.addFolder')}
                    </Button>
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3 text-small">
                <span className="text-muted-foreground">{t('local.runFolder')}</span>
                <span
                    className="min-w-0 flex-1 truncate font-mono text-mono-sm"
                    title={worker.runFolder}
                >
                    {worker.runFolder}
                </span>
                <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="text-err-text"
                    onClick={() => void bridge?.workers.remove(worker.name)}
                >
                    {t('local.remove')}
                </Button>
            </div>
        </div>
    );
}
