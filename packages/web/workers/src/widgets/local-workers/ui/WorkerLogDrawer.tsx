import type { LocalWorker } from '@landed/contracts';
import { Button, SegmentedControl } from '@landed/design-system';
import { useDesktopBridge } from '@landed/web-shell';
import { Copy, FolderOpen, Lock, ScrollText, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';

/** How often the drawer reads the log again while it is open. */
const FOLLOW_MS = 1_500;

const Filter = { All: 'all', Jobs: 'jobs', Warnings: 'warnings', Errors: 'errors' } as const;
type Filter = (typeof Filter)[keyof typeof Filter];

const isError = (line: string) => / err {3}|✗|\berror\b/i.test(line);
const isWarning = (line: string) => / ! |\bwarn/i.test(line) || isError(line);
const isJob = (line: string) => /job|claimed|▸|✓/i.test(line);

const MATCHES: Record<Filter, (line: string) => boolean> = {
    all: () => true,
    jobs: isJob,
    warnings: isWarning,
    errors: isError,
};

export interface WorkerLogDrawerProps {
    readonly name: string;
    readonly worker: LocalWorker | undefined;
    readonly onClose: () => void;
}

/**
 * A local worker's live log at the bottom of the window: the last lines of its log file,
 * followed every 1.5 s, filtered (all, jobs, warnings, errors), with "Open log file" and Copy.
 * Secret values were masked before the lines were written.
 */
export function WorkerLogDrawer({ name, worker, onClose }: WorkerLogDrawerProps) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const bridge = useDesktopBridge();
    const headingId = useId();
    const [lines, setLines] = useState<readonly string[]>([]);
    const [filter, setFilter] = useState<Filter>(Filter.All);
    const bottom = useRef<HTMLDivElement>(null);
    const closeRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (bridge === null) return;
        let live = true;
        const read = () =>
            void bridge.workers.log(name).then((read) => {
                if (live) setLines(read);
            });
        read();
        const timer = setInterval(read, FOLLOW_MS);
        return () => {
            live = false;
            clearInterval(timer);
        };
    }, [bridge, name]);

    useEffect(() => {
        closeRef.current?.focus();
    }, [name]);
    useEffect(() => {
        bottom.current?.scrollIntoView({ block: 'end' });
    }, [lines, filter]);

    const shown = lines.filter(MATCHES[filter]);
    const following = worker?.state === 'running' || worker?.state === 'starting';

    return (
        <section
            aria-labelledby={headingId}
            className="fixed inset-x-2 bottom-2 z-30 flex h-[18rem] flex-col overflow-hidden rounded-box border border-line-3 bg-code-bg text-code-text shadow-lift min-[51.25rem]:left-[calc(var(--nav-w)+0.5rem)]"
            onKeyDown={(event) => {
                if (event.key === 'Escape') onClose();
            }}
        >
            <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2">
                <ScrollText aria-hidden="true" className="size-4 text-muted-foreground" />
                <h2 id={headingId} className="flex items-center gap-2 font-mono font-semibold">
                    {t('local.log')} <span className="text-foreground">{name}</span>
                </h2>
                {following && (
                    <span className="flex items-center gap-1.5 text-small text-muted-foreground">
                        <span aria-hidden="true" className="m-pulse size-1.5 rounded-full bg-ok" />
                        {t('log.following')}
                    </span>
                )}
                <SegmentedControl
                    legend={t('log.filter')}
                    legendHidden
                    options={[
                        { value: Filter.All, label: t('log.all') },
                        { value: Filter.Jobs, label: t('log.jobs') },
                        { value: Filter.Warnings, label: t('log.warnings') },
                        { value: Filter.Errors, label: t('log.errors') },
                    ]}
                    value={filter}
                    onValueChange={(value) => setFilter(value as Filter)}
                    className="ms-auto"
                />
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void bridge?.workers.openLog(name)}
                >
                    <FolderOpen aria-hidden="true" />
                    {t('log.open')}
                </Button>
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void navigator.clipboard.writeText(shown.join('\n'))}
                >
                    <Copy aria-hidden="true" />
                    {t('log.copy')}
                </Button>
                <Button
                    ref={closeRef}
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('log.close')}
                    onClick={onClose}
                >
                    <X aria-hidden="true" />
                </Button>
            </header>
            <div
                className="min-h-0 flex-1 overflow-auto px-4 py-2 font-mono text-[0.75rem] leading-5"
                tabIndex={0}
                aria-label={t('local.logFor', { name })}
            >
                {shown.length === 0 ? (
                    <p className="text-muted-foreground">{t('log.empty')}</p>
                ) : (
                    shown.map((line, index) => (
                        <div
                            key={`${index}-${line}`}
                            className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${isError(line) ? 'text-err-text' : isWarning(line) ? 'text-warn-text' : ''}`}
                        >
                            {line}
                        </div>
                    ))
                )}
                <div ref={bottom} />
            </div>
            <footer className="flex items-center gap-2 border-t border-line px-4 py-1.5 text-small text-muted-foreground">
                <Lock aria-hidden="true" className="size-3.5" />
                <span className="truncate">{t('log.footer', { file: worker?.logFile ?? '' })}</span>
            </footer>
        </section>
    );
}
