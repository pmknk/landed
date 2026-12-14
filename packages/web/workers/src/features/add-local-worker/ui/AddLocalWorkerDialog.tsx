import { LOCAL_WORKER_BATCH, LOCAL_WORKER_NAME_PATTERN, type LocalWorker } from '@landed/contracts';
import {
    Button,
    Checkbox,
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Field,
    Input,
    SegmentedControl,
} from '@landed/design-system';
import { useAnnounce, useDesktopBridge } from '@landed/web-shell';
import { Cpu, Folder, Laptop, Lightbulb, Play, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useDesktopInfo, workerNamesFrom } from '../../../entities/local-worker';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';

export interface AddLocalWorkerDialogProps {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** The local workers there are, to check the name and suggest the next one. */
    readonly workers: readonly LocalWorker[];
    /** Told the names that were added. */
    readonly onAdded?: (names: readonly string[]) => void;
}

/**
 * Landed Desktop's "Add local worker": the next free name, how many identical workers (1–4),
 * terminal allowed and start with Landed on by default, pages folders from this computer's
 * own folder dialog; "Add and start" makes them in the workspace and starts them at once.
 */
export function AddLocalWorkerDialog({
    open,
    onOpenChange,
    workers,
    onAdded,
}: AddLocalWorkerDialogProps) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('addLocal.close')} className="max-w-[32.5rem] gap-0 p-0">
                {open && (
                    <AddLocalWorkerForm
                        workers={workers}
                        close={() => onOpenChange(false)}
                        onAdded={onAdded}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

function AddLocalWorkerForm({
    workers,
    close,
    onAdded,
}: {
    readonly workers: readonly LocalWorker[];
    readonly close: () => void;
    readonly onAdded?: (names: readonly string[]) => void;
}) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const announce = useAnnounce();
    const bridge = useDesktopBridge();
    const info = useDesktopInfo();
    const [name, setName] = useState('');
    const [count, setCount] = useState(1);
    const [allowTerminal, setAllowTerminal] = useState(true);
    const [startWithLanded, setStartWithLanded] = useState(true);
    const [pagesDirs, setPagesDirs] = useState<readonly string[]>([]);
    const [touched, setTouched] = useState(false);
    const [adding, setAdding] = useState(false);
    const [failure, setFailure] = useState<string | null>(null);

    useEffect(() => {
        void bridge?.workers
            .suggestName()
            .then((suggested) => setName((current) => current || suggested));
    }, [bridge]);

    const taken = new Set(workers.map((worker) => worker.name));
    const trimmed = name.trim();
    const suggestion =
        workerNamesFrom('worker-1', taken.size + 1, new Set()).find(
            (candidate) => !taken.has(candidate),
        ) ?? '';
    let nameError: string | null = null;
    if (!LOCAL_WORKER_NAME_PATTERN.test(trimmed)) nameError = t('addLocal.nameInvalid');
    else if (taken.has(trimmed)) nameError = t('addLocal.nameUsed', { name: trimmed, suggestion });
    const names = nameError === null ? workerNamesFrom(trimmed, count, taken) : [];
    const shownError = touched || trimmed !== '' ? nameError : null;

    async function addFolder(): Promise<void> {
        const folder = await bridge?.chooseFolder({ title: t('addLocal.pagesFolders') });
        if (folder)
            setPagesDirs((current) => (current.includes(folder) ? current : [...current, folder]));
    }

    async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
        event.preventDefault();
        setTouched(true);
        if (nameError !== null || bridge === null || adding) return;
        setAdding(true);
        setFailure(null);
        try {
            await bridge.workers.add({
                name: trimmed,
                count,
                settings: { allowTerminal, startWithLanded, pagesDirs },
            });
            announce(t('addLocal.added', { count: names.length, names: names.join(', ') }));
            onAdded?.(names);
            close();
        } catch (error) {
            setFailure(
                t('addLocal.failed', {
                    message:
                        error instanceof Error
                            ? error.message.replace(
                                  /^Error invoking remote method '[^']+': (Error: )?/,
                                  '',
                              )
                            : '',
                }),
            );
        } finally {
            setAdding(false);
        }
    }

    return (
        <form onSubmit={(event) => void submit(event)} noValidate>
            <DialogHeader className="px-5 pt-5">
                <DialogTitle className="flex items-center gap-2.5 text-h2">
                    <span
                        aria-hidden="true"
                        className="inline-flex size-7 items-center justify-center rounded-ctl bg-info-bg text-info-text"
                    >
                        <Laptop className="size-4" />
                    </span>
                    {t('addLocal.title')}
                </DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-4 px-5 py-4">
                <p className="flex gap-2 rounded-box border border-info-line bg-info-bg px-3 py-2 text-info-text">
                    <Lightbulb aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    {t('addLocal.tip')}
                </p>
                <Field
                    label={t('addLocal.name')}
                    description={t('addLocal.nameHint')}
                    error={shownError ?? undefined}
                >
                    <Input
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        onBlur={() => setTouched(true)}
                        autoComplete="off"
                        spellCheck={false}
                        className="font-mono"
                        maxLength={40}
                    />
                </Field>
                <div className="flex flex-col gap-1.5">
                    <SegmentedControl
                        legend={t('addLocal.howMany')}
                        options={Array.from(
                            { length: LOCAL_WORKER_BATCH.max - LOCAL_WORKER_BATCH.min + 1 },
                            (_, index) => {
                                const value = String(LOCAL_WORKER_BATCH.min + index);
                                return { value, label: value };
                            },
                        )}
                        value={String(count)}
                        onValueChange={(value) => setCount(Number(value))}
                        className="[&_label]:flex-1"
                    />
                    {names.length > 0 && (
                        <p className="text-small text-muted-foreground">
                            {t('addLocal.howManyHint', {
                                count: names.length,
                                first: names[0],
                                names: names.join(', '),
                            })}
                        </p>
                    )}
                </div>
                <div className="flex flex-col gap-2">
                    <div className="rounded-box border border-line px-3 py-2.5">
                        <Checkbox
                            checked={allowTerminal}
                            onChange={(event) => setAllowTerminal(event.target.checked)}
                            label={
                                <span className="font-semibold">{t('addLocal.allowTerminal')}</span>
                            }
                            description={t('addLocal.allowTerminalHint')}
                        />
                    </div>
                    <div className="rounded-box border border-line px-3 py-2.5">
                        <Checkbox
                            checked={startWithLanded}
                            onChange={(event) => setStartWithLanded(event.target.checked)}
                            label={
                                <span className="font-semibold">
                                    {t('addLocal.startWithLanded')}
                                </span>
                            }
                            description={t('addLocal.startWithLandedHint')}
                        />
                    </div>
                </div>
                <fieldset className="flex flex-col gap-1.5">
                    <legend className="mb-1.5 font-semibold">{t('addLocal.pagesFolders')}</legend>
                    <div className="flex flex-col gap-1.5 rounded-box border border-dashed border-line-3 px-3 py-2">
                        {pagesDirs.length === 0 ? (
                            <div className="flex items-center gap-2 text-text-2">
                                <Folder
                                    aria-hidden="true"
                                    className="size-4 shrink-0 text-muted-foreground"
                                />
                                <span className="min-w-0 flex-1">{t('local.noPagesFolders')}</span>
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => void addFolder()}
                                >
                                    {t('local.addFolder')}
                                </Button>
                            </div>
                        ) : (
                            <>
                                <ul className="flex flex-col gap-1">
                                    {pagesDirs.map((dir) => (
                                        <li key={dir} className="flex items-center gap-2">
                                            <Folder
                                                aria-hidden="true"
                                                className="size-4 shrink-0 text-muted-foreground"
                                            />
                                            <span
                                                className="min-w-0 flex-1 truncate font-mono text-mono-sm"
                                                title={dir}
                                            >
                                                {dir}
                                            </span>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon"
                                                aria-label={t('local.removeFolder', {
                                                    folder: dir,
                                                })}
                                                onClick={() =>
                                                    setPagesDirs((current) =>
                                                        current.filter((other) => other !== dir),
                                                    )
                                                }
                                            >
                                                <X aria-hidden="true" />
                                            </Button>
                                        </li>
                                    ))}
                                </ul>
                                <Button
                                    type="button"
                                    variant="link"
                                    size="sm"
                                    className="self-start"
                                    onClick={() => void addFolder()}
                                >
                                    {t('local.addFolder')}
                                </Button>
                            </>
                        )}
                    </div>
                    <p className="text-small text-muted-foreground">
                        {t('addLocal.pagesFoldersHint')}
                    </p>
                </fieldset>
                {info && (
                    <p className="flex gap-2 text-small text-muted-foreground">
                        <Cpu aria-hidden="true" className="mt-px size-3.5 shrink-0" />
                        {t('addLocal.memoryNote', { count: workers.length, memory: info.memoryGb })}
                    </p>
                )}
                {failure && (
                    <p role="alert" className="text-small text-err-text">
                        {failure}
                    </p>
                )}
            </div>
            <DialogFooter className="border-t border-line px-5 py-3.5">
                <Button type="button" variant="ghost" onClick={close}>
                    {t('addLocal.cancel')}
                </Button>
                <Button type="submit" disabled={adding}>
                    <Play aria-hidden="true" />
                    {adding ? t('addLocal.adding') : t('addLocal.submit')}
                </Button>
            </DialogFooter>
        </form>
    );
}
