import { useQuery } from '@tanstack/react-query';
import type { IssuedWorkerToken, WorkerSummary } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Button,
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Field,
    Input,
} from '@landed/design-system';
import { useAnnounce, useApiClient, useFocusAfterRender } from '@landed/web-shell';
import { Check, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { isOnline, workerDetails, workerQueries } from '../../../entities/worker';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';
import { TokenAndCommand } from '../../../shared/ui/TokenAndCommand';
import { useCreateWorker } from '../api/create-worker.mutation';
import { useAddWorkerForm, workerNameMessage } from '../model/add-worker.form';
import { suggestWorkerName } from '../model/suggest-worker-name';

/** How often the list is read while the dialog waits for its worker's first hello. */
const POLL_INTERVAL_MS = 3_000;

/** The dialog's steps, in order. */
const Step = { Name: 1, Command: 2, Connected: 3 } as const;
type Step = (typeof Step)[keyof typeof Step];

/** The dialog's sections: a padded body, then the footer on a line. */
const BODY = 'flex flex-col gap-4 px-5 py-[1.125rem]';
const FOOTER = 'border-t border-line px-5 py-3.5';

export interface AddWorkerDialogProps {
    readonly workspaceId: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /**
     * The address the other machine reaches Landed at, for its command; this page's origin when
     * not given (Landed Desktop gives its network address).
     */
    readonly host?: string;
}

/**
 * "Add worker", in three steps shown at its top: a name, prefilled with the browser's platform
 * ("My Mac"); then, once created, the worker's token and the command that starts it, each with
 * Copy, and its status, read every 3 s while the dialog is open, "Waiting for your worker to
 * connect…" until it says hello; then "Connected: host · os · vX" and Done. The token lives in
 * this dialog's state only and is gone once it closes. Closing early ("Finish later") keeps the
 * worker: it shows on the Workers page as waiting.
 */
export function AddWorkerDialog({ workspaceId, open, onOpenChange, host }: AddWorkerDialogProps) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {/* Opens on the name field, its first control (Radix's own first focus). */}
            <DialogContent closeLabel={t('add.close')} className="max-w-[36.25rem] gap-0 p-0">
                {/* Mounted only while open, so every opening starts at the first step. */}
                {open && (
                    <AddWorkerSteps
                        workspaceId={workspaceId}
                        host={host}
                        close={() => onOpenChange(false)}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

function AddWorkerSteps({
    workspaceId,
    host,
    close,
}: {
    readonly workspaceId: string;
    readonly host: string | undefined;
    readonly close: () => void;
}) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const announce = useAnnounce();
    const api = useApiClient();
    const focusAfterRender = useFocusAfterRender();
    const [suggestedName] = useState(() => suggestWorkerName(navigator, t));
    const form = useAddWorkerForm(suggestedName);
    const create = useCreateWorker(workspaceId);
    const [failed, setFailed] = useState(false);
    const [issued, setIssued] = useState<IssuedWorkerToken | null>(null);
    const [connected, setConnected] = useState<WorkerSummary | null>(null);
    const commandRef = useRef<HTMLDivElement>(null);
    const doneRef = useRef<HTMLButtonElement>(null);

    const list = useQuery({
        ...workerQueries.list(api, workspaceId),
        enabled: issued !== null && connected === null,
        refetchInterval: POLL_INTERVAL_MS,
    });
    const online = issued
        ? list.data?.workers.find((worker) => worker.id === issued.worker.id && isOnline(worker))
        : undefined;

    // The worker said hello: the dialog shows where it runs, once, and stops waiting.
    useEffect(() => {
        if (!online || connected) return;
        setConnected(online);
        announce(t('add.online', { name: online.name }));
        focusAfterRender(() => doneRef.current);
    }, [announce, connected, focusAfterRender, online, t]);

    const step: Step = connected ? Step.Connected : issued ? Step.Command : Step.Name;

    const createIfValid = form.handleSubmit(async (values) => {
        if (create.isPending) return;
        setFailed(false);
        try {
            setIssued(await create.mutateAsync(values));
            focusAfterRender(() => commandRef.current);
        } catch {
            setFailed(true);
        }
    });

    function submit(event: FormEvent<HTMLFormElement>): void {
        void createIfValid(event);
    }

    const nameCode = form.formState.errors.name?.type;
    const steps = [t('add.step.name'), t('add.step.command'), t('add.step.connected')];

    return (
        <>
            <DialogHeader className="gap-2.5 px-5 pt-5">
                <DialogTitle className="text-h2">{t('add.title')}</DialogTitle>
                <ol
                    aria-label={t('add.steps')}
                    className="flex flex-wrap gap-1.5 text-small text-muted-foreground"
                >
                    {steps.map((label, index) => {
                        const number = index + 1;
                        const current = number === step;
                        const done = number < step || step === Step.Connected;
                        return (
                            <li
                                key={label}
                                aria-current={current ? 'step' : undefined}
                                className={`flex items-center gap-1.5 ${current ? 'text-foreground' : ''}`}
                            >
                                <span
                                    aria-hidden="true"
                                    className={`inline-flex size-4 items-center justify-center rounded-full font-mono text-[0.625rem] font-bold transition-colors duration-300 ${
                                        current || done
                                            ? done
                                                ? 'bg-ok text-primary-foreground'
                                                : 'bg-primary text-primary-foreground'
                                            : 'bg-muted-bg text-muted-foreground'
                                    }`}
                                >
                                    {done ? (
                                        <Check className="size-2.5" strokeWidth={3.4} />
                                    ) : (
                                        number
                                    )}
                                </span>
                                {label}
                                {index < steps.length - 1 && (
                                    <span aria-hidden="true" className="text-faint">
                                        —
                                    </span>
                                )}
                            </li>
                        );
                    })}
                </ol>
            </DialogHeader>

            {step === Step.Name && (
                <form noValidate onSubmit={submit}>
                    <DialogBody className={BODY}>
                        {failed && (
                            <Alert variant="err" className="border-err-line [&>svg]:size-4">
                                <AlertDescription className="text-body text-err-text">
                                    {t('add.failed')}
                                </AlertDescription>
                            </Alert>
                        )}
                        <Field
                            label={t('add.nameLabel')}
                            description={t('add.nameHint')}
                            error={nameCode ? workerNameMessage(String(nameCode)) : undefined}
                        >
                            <Input
                                type="text"
                                autoComplete="off"
                                {...form.register('name', { onChange: () => setFailed(false) })}
                            />
                        </Field>
                        <p className="flex gap-2 rounded-ctl bg-muted-bg px-3 py-2.5 text-small text-text-2">
                            <ShieldCheck
                                aria-hidden="true"
                                className="mt-px size-3.5 flex-none"
                                strokeWidth={2}
                            />
                            {t('add.privacy')}
                        </p>
                    </DialogBody>
                    <DialogFooter className={FOOTER}>
                        <Button type="button" variant="secondary" onClick={close}>
                            {t('add.cancel')}
                        </Button>
                        <Button type="submit" loading={create.isPending} loadingLabel="">
                            {t('add.create')}
                            <span aria-hidden="true" className="arr">
                                →
                            </span>
                        </Button>
                    </DialogFooter>
                </form>
            )}

            {step === Step.Command && issued && (
                <>
                    <DialogBody ref={commandRef} tabIndex={-1} className={`${BODY} outline-none`}>
                        <DialogDescription className="text-body text-text-2">
                            <Trans
                                t={t}
                                i18nKey="add.run"
                                values={{ name: issued.worker.name }}
                                components={{ b: <b className="font-semibold text-foreground" /> }}
                            />
                        </DialogDescription>
                        <TokenAndCommand token={issued.token} host={host} />
                        <div
                            role="status"
                            className="flex items-center gap-3 rounded-[10px] border border-dashed border-info-line bg-info-deep p-3.5"
                        >
                            <span
                                aria-hidden="true"
                                className="m-breathe size-2.5 flex-none rounded-full bg-link"
                            />
                            <span className="flex flex-1 flex-col">
                                <span className="font-medium">{t('add.waiting')}</span>
                                <span className="text-small text-muted-foreground">
                                    {t('add.waitingHint')}
                                </span>
                            </span>
                        </div>
                    </DialogBody>
                    <DialogFooter className={FOOTER}>
                        <Button type="button" variant="secondary" onClick={close}>
                            {t('add.later')}
                        </Button>
                    </DialogFooter>
                </>
            )}

            {step === Step.Connected && connected && (
                <>
                    <DialogBody className={BODY}>
                        <p
                            role="status"
                            className="m-scale flex items-center gap-3 rounded-[10px] border border-ok-line bg-ok-bg p-3.5 text-ok-text"
                        >
                            <span
                                aria-hidden="true"
                                className="inline-flex size-6 flex-none items-center justify-center rounded-full bg-ok text-primary-foreground"
                            >
                                <Check className="size-[0.8125rem]" strokeWidth={3} />
                            </span>
                            <span className="font-medium [overflow-wrap:anywhere]">
                                {t('add.connected', { details: workerDetails(connected) })}
                            </span>
                        </p>
                    </DialogBody>
                    <DialogFooter className={FOOTER}>
                        <Button ref={doneRef} type="button" onClick={close}>
                            {t('add.done')}
                        </Button>
                    </DialogFooter>
                </>
            )}
        </>
    );
}
