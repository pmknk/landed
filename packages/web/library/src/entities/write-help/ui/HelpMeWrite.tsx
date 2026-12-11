import { useQuery } from '@tanstack/react-query';
import {
    isTestRunOver,
    TestRunState,
    WRITE_INTENTS,
    type WriteContextItem,
    type WriteFieldKind,
    type WriteIntent,
} from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Button,
    Checkbox,
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
    Spinner,
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@landed/design-system';
import { ApiError, useApiClient } from '@landed/web-shell';
import { isOnline, workerQueries } from '@landed/web-workers';
import { Sparkles } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { TextDiff } from '../../../shared/ui/TextDiff';
import {
    useCancelWriteHelp,
    useCreateWriteHelp,
    writeHelpQueries,
} from '../api/write-help.queries';

const UNPROCESSABLE = 422;

export interface HelpMeWriteProps {
    readonly workspaceId: string;
    /** Which field it writes: its quick asks, its model and how Claude is told about it. */
    readonly field: WriteFieldKind;
    /** The field's name as the form shows it ("What should change"). */
    readonly fieldLabel: string;
    /** The field's text now, read when the help runs and when its answer is used. */
    readonly getValue: () => string;
    /** Puts Claude's text into the field ("Replace", or the text with it below). */
    readonly onApply: (text: string) => void;
    /** The other fields of the form that help, read when the help runs. */
    readonly getContext?: () => readonly WriteContextItem[];
    /** The project the field belongs to: its worker is picked first. */
    readonly projectId?: string | null;
    /** The worker to pick first when it is online (the project's). */
    readonly preferredWorkerId?: string | null;
    /** Offers "Let Claude look at the code" (in the project's primary repository). */
    readonly canReadCode?: boolean;
    readonly disabled?: boolean;
}

/**
 * "Help me write" (sparkles), for a field's label row. It opens a dialog: what the person wants
 * (quick asks for this field, or their own words), the worker it runs on (online ones only),
 * and for a project's field "Let Claude look at the code". While Claude writes it says so on
 * which worker, with Cancel. Then it shows Claude's text as a diff against the field's text,
 * Claude's note and what it cost, with Replace, Insert below, Try again and Cancel. With no
 * worker online the button is unavailable and says why.
 */
export function HelpMeWrite(props: HelpMeWriteProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const hintId = useId();
    const [open, setOpen] = useState(false);
    const workers = useQuery({
        ...workerQueries.list(api, props.workspaceId),
        refetchInterval: 15_000,
    });
    const online = (workers.data?.workers ?? []).filter(isOnline);
    const unavailable =
        props.disabled === true || (workers.data !== undefined && online.length === 0);

    const button = (
        <button
            type="button"
            aria-disabled={unavailable || undefined}
            aria-describedby={unavailable ? hintId : undefined}
            className={`relative inline-flex h-4 items-center gap-1 rounded-[5px] px-1 leading-4 whitespace-nowrap after:absolute after:-inset-1 after:content-[""] text-small font-medium focus-visible:shadow-focus focus-visible:outline-none ${
                unavailable
                    ? 'cursor-not-allowed text-muted-foreground opacity-70'
                    : 'text-info-text hover:bg-info-bg'
            }`}
            onClick={() => {
                if (!unavailable) setOpen(true);
            }}
        >
            <Sparkles aria-hidden="true" className="size-3.5" strokeWidth={2} />
            {t('writeHelp.button')}
        </button>
    );

    return (
        <>
            {unavailable ? (
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>{button}</TooltipTrigger>
                        <TooltipContent id={hintId}>
                            {props.disabled === true
                                ? t('writeHelp.readOnly')
                                : t('writeHelp.noWorker')}
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            ) : (
                button
            )}
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent
                    closeLabel={t('writeHelp.close')}
                    className="max-w-[40rem] gap-0 p-0"
                >
                    {open && <HelpDialogBody {...props} close={() => setOpen(false)} />}
                </DialogContent>
            </Dialog>
        </>
    );
}

type Step = 'ask' | 'running' | 'result';

function HelpDialogBody({
    workspaceId,
    field,
    fieldLabel,
    getValue,
    onApply,
    getContext,
    projectId = null,
    preferredWorkerId = null,
    canReadCode = false,
    close,
}: HelpMeWriteProps & { readonly close: () => void }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const ids = { request: useId(), worker: useId(), intents: useId() };
    const workers = useQuery({ ...workerQueries.list(api, workspaceId), refetchInterval: 10_000 });
    const list = workers.data?.workers ?? [];
    const online = list.filter(isOnline);
    const [intents, setIntents] = useState<readonly WriteIntent[]>(() =>
        getValue().trim() === '' ? ['fromNotes'] : [],
    );
    const [request, setRequest] = useState('');
    const [picked, setPicked] = useState<string | null>(null);
    const [readCode, setReadCode] = useState(false);
    const [helpId, setHelpId] = useState<string | null>(null);
    const [before, setBefore] = useState('');
    const [startFailure, setStartFailure] = useState<'offline' | 'failed' | null>(null);
    const [askMissing, setAskMissing] = useState(false);
    const create = useCreateWriteHelp(workspaceId);
    const cancel = useCancelWriteHelp(workspaceId);
    const help = useQuery({
        ...writeHelpQueries.detail(api, workspaceId, helpId ?? ''),
        enabled: helpId !== null,
    });

    const workerId =
        picked ??
        (preferredWorkerId !== null && online.some(({ id }) => id === preferredWorkerId)
            ? preferredWorkerId
            : (online[0]?.id ?? null));
    const workerName = list.find(({ id }) => id === workerId)?.name ?? '';
    const current = helpId === null ? undefined : help.data;
    const step: Step =
        create.isPending ||
        (helpId !== null && (current === undefined || !isTestRunOver(current.state)))
            ? 'running'
            : current?.state === TestRunState.enum.finished && current.text !== null
              ? 'result'
              : 'ask';
    const failed =
        current !== undefined &&
        isTestRunOver(current.state) &&
        current.state !== TestRunState.enum.cancelled &&
        (current.state !== TestRunState.enum.finished || current.text === null);

    const run = () => {
        if (workerId === null) return;
        if (intents.length === 0 && request.trim() === '') {
            setAskMissing(true);
            return;
        }
        setAskMissing(false);
        setStartFailure(null);
        setHelpId(null);
        const text = getValue();
        setBefore(text);
        create.mutate(
            {
                workerId,
                projectId,
                field,
                text,
                intents: [...intents],
                request: request.trim(),
                context: [...(getContext?.() ?? [])],
                readCode: canReadCode && projectId !== null && readCode,
            },
            {
                onSuccess: (created) => setHelpId(created.id),
                onError: (error) =>
                    setStartFailure(
                        error instanceof ApiError && error.status === UNPROCESSABLE
                            ? 'offline'
                            : 'failed',
                    ),
            },
        );
    };
    // Closing the dialog while Claude writes stops the job.
    const runningId = useRef<string | null>(null);
    runningId.current = step === 'running' ? helpId : null;
    const cancelLater = useRef(cancel.mutate);
    cancelLater.current = cancel.mutate;
    useEffect(
        () => () => {
            if (runningId.current !== null) cancelLater.current(runningId.current);
        },
        [],
    );

    const stop = () => {
        if (helpId !== null && current !== undefined && !isTestRunOver(current.state)) {
            cancel.mutate(helpId);
        }
        setHelpId(null);
    };
    const finish = (text: string) => {
        onApply(text);
        close();
    };

    return (
        <>
            <DialogHeader className="gap-1.5 px-5 pt-5">
                <DialogTitle className="flex items-center gap-2 text-h2">
                    <Sparkles
                        aria-hidden="true"
                        className="size-5 text-info-text"
                        strokeWidth={1.8}
                    />
                    {t('writeHelp.title')}
                </DialogTitle>
                <DialogDescription className="text-text-2">
                    {t('writeHelp.forField', { field: fieldLabel })}
                </DialogDescription>
            </DialogHeader>

            {step === 'ask' && (
                <DialogBody className="flex flex-col gap-4 px-5 py-[1.125rem]">
                    {startFailure !== null && (
                        <Alert variant="err">
                            <AlertDescription>
                                {t(`writeHelp.start.${startFailure}`)}
                            </AlertDescription>
                        </Alert>
                    )}
                    {failed && (
                        <Alert variant="err">
                            <AlertDescription>
                                {current.error ?? t('writeHelp.failed')}
                            </AlertDescription>
                        </Alert>
                    )}
                    <div className="flex flex-col gap-2">
                        <span id={ids.intents} className="font-medium">
                            {t('writeHelp.what')}
                        </span>
                        <div
                            role="group"
                            aria-labelledby={ids.intents}
                            className="flex flex-wrap gap-1.5"
                        >
                            {WRITE_INTENTS[field].map((one) => (
                                <button
                                    key={one}
                                    type="button"
                                    aria-pressed={intents.includes(one)}
                                    className={`inline-flex h-7 items-center rounded-full border px-3 text-small font-medium focus-visible:shadow-focus focus-visible:outline-none ${
                                        intents.includes(one)
                                            ? 'border-indicator bg-info-bg text-info-text'
                                            : 'border-line bg-background text-text-2 hover:bg-surface'
                                    }`}
                                    onClick={() => {
                                        setIntents(
                                            intents.includes(one)
                                                ? intents.filter((picked) => picked !== one)
                                                : [...intents, one],
                                        );
                                        setAskMissing(false);
                                    }}
                                >
                                    {t(`writeHelp.intent.${one}`)}
                                </button>
                            ))}
                        </div>
                        <label htmlFor={ids.request} className="sr-only">
                            {t('writeHelp.requestLabel')}
                        </label>
                        <textarea
                            id={ids.request}
                            rows={2}
                            value={request}
                            maxLength={2000}
                            aria-invalid={askMissing || undefined}
                            aria-describedby={askMissing ? `${ids.request}-error` : undefined}
                            placeholder={t('writeHelp.requestPlaceholder')}
                            className="w-full min-w-0 rounded-ctl border border-control bg-background px-3 py-2 text-body-lg text-foreground placeholder:text-muted-foreground focus-visible:border-indicator focus-visible:shadow-focus-control focus-visible:outline-2 focus-visible:outline-transparent aria-invalid:border-err sm:text-body"
                            onChange={(event) => {
                                setRequest(event.target.value);
                                setAskMissing(false);
                            }}
                        />
                        {askMissing && (
                            <p id={`${ids.request}-error`} className="text-small text-err-text">
                                {t('writeHelp.askNeeded')}
                            </p>
                        )}
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <span id={ids.worker} className="font-medium">
                            {t('writeHelp.worker')}
                        </span>
                        {online.length === 0 ? (
                            <p className="text-small text-warn-text">{t('writeHelp.noWorker')}</p>
                        ) : (
                            <Select value={workerId ?? undefined} onValueChange={setPicked}>
                                <SelectTrigger aria-labelledby={ids.worker} className="sm:max-w-80">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {list.map((worker) => (
                                        <SelectItem
                                            key={worker.id}
                                            value={worker.id}
                                            disabled={!isOnline(worker)}
                                        >
                                            {isOnline(worker)
                                                ? worker.name
                                                : t('testRun.offlineWorker', { name: worker.name })}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        )}
                    </div>
                    {canReadCode && projectId !== null && (
                        <Checkbox
                            label={t('writeHelp.readCode')}
                            description={t('writeHelp.readCodeHint')}
                            checked={readCode}
                            onChange={(event) => setReadCode(event.target.checked)}
                        />
                    )}
                </DialogBody>
            )}

            {step === 'running' && (
                <DialogBody
                    role="status"
                    className="flex min-h-40 flex-col items-center justify-center gap-2 px-5 py-8 text-center"
                >
                    <Spinner className="size-5 text-info-text" />
                    <p className="font-medium">{t('writeHelp.writing', { worker: workerName })}</p>
                    {current?.statusLine && current.state === TestRunState.enum.queued && (
                        <p className="text-small text-muted-foreground">{current.statusLine}</p>
                    )}
                    {current?.state === TestRunState.enum.queued && (
                        <p className="text-small text-muted-foreground">{t('writeHelp.queued')}</p>
                    )}
                </DialogBody>
            )}

            {step === 'result' && current?.text != null && (
                <>
                    <DialogBody className="flex flex-col gap-3 px-5 py-[1.125rem]">
                        {current.note && (
                            <p className="rounded-ctl bg-info-bg px-3.5 py-2.5 text-small text-info-text">
                                {current.note}
                            </p>
                        )}
                        <div className="flex flex-col gap-1.5">
                            <h3 className="text-small font-semibold text-text-2">
                                {before.trim() === ''
                                    ? t('writeHelp.suggestionNew')
                                    : t('writeHelp.suggestion')}
                            </h3>
                            <TextDiff before={before} after={current.text} />
                        </div>
                    </DialogBody>
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line px-5 py-2.5">
                        <button
                            type="button"
                            className="text-small text-link"
                            onClick={() => setHelpId(null)}
                        >
                            {t('writeHelp.changeAsk')}
                        </button>
                        <p className="text-small text-muted-foreground">
                            {[
                                t('writeHelp.on', { worker: workerName }),
                                current.costUsd === null
                                    ? null
                                    : t('writeHelp.cost', { cost: current.costUsd.toFixed(4) }),
                                current.durationMs === null
                                    ? null
                                    : t('writeHelp.took', {
                                          seconds: Math.max(
                                              1,
                                              Math.round(current.durationMs / 1000),
                                          ),
                                      }),
                            ]
                                .filter((part) => part !== null)
                                .join(' · ')}
                        </p>
                    </div>
                </>
            )}

            <DialogFooter className="flex-wrap border-t border-line px-5 py-3.5">
                {step === 'ask' && (
                    <>
                        <Button type="button" variant="secondary" onClick={close}>
                            {t('writeHelp.cancel')}
                        </Button>
                        <Button type="button" disabled={workerId === null} onClick={run}>
                            <Sparkles aria-hidden="true" />
                            {t('writeHelp.run')}
                        </Button>
                    </>
                )}
                {step === 'running' && (
                    <Button type="button" variant="secondary" onClick={stop}>
                        {t('writeHelp.cancel')}
                    </Button>
                )}
                {step === 'result' && current?.text != null && (
                    <>
                        <Button type="button" variant="secondary" onClick={close}>
                            {t('writeHelp.cancel')}
                        </Button>
                        <Button type="button" variant="secondary" onClick={run}>
                            {t('writeHelp.tryAgain')}
                        </Button>
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={() => {
                                const now = getValue();
                                const text = current.text ?? '';
                                finish(
                                    now.trim() === ''
                                        ? text
                                        : `${now.replace(/\s+$/, '')}\n\n${text}`,
                                );
                            }}
                        >
                            {t('writeHelp.insertBelow')}
                        </Button>
                        <Button type="button" onClick={() => finish(current.text ?? '')}>
                            {t('writeHelp.replace')}
                        </Button>
                    </>
                )}
            </DialogFooter>
        </>
    );
}
