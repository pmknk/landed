import { useId, useState } from 'react';
import type { RerunMode, TicketDetail } from '@landed/contracts';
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
} from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { History, RotateCcw, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { titleOnMap } from '../../../entities/ticket';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { CHOICE_CARD, TEXTAREA } from '../../../shared/ui/text-styles';
import { useRerunStep } from '../api/rerun-step.mutation';
import { sessionOf, type RerunKind } from '../model/rerun';

export interface RerunStepDialogProps {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    /** The block to run again. */
    readonly nodeId: string;
    readonly kind: RerunKind;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
}

/**
 * Asks before "Restart step" or "Run from this step": what stops, what runs again and that the
 * branch is not reset; for an agent, whether it continues its session (the default when it has
 * one) or starts fresh, and an optional note for it.
 */
export function RerunStepDialog({
    workspaceId,
    ticket,
    nodeId,
    kind,
    open,
    onOpenChange,
}: RerunStepDialogProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('cancel')} className="max-w-[36rem] gap-0 p-0">
                {open && (
                    <RerunForm
                        workspaceId={workspaceId}
                        ticket={ticket}
                        nodeId={nodeId}
                        kind={kind}
                        onOpenChange={onOpenChange}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

/** The dialog's content, made each time it opens (so its choices start over). */
function RerunForm({
    workspaceId,
    ticket,
    nodeId,
    kind,
    onOpenChange,
}: Omit<RerunStepDialogProps, 'open'>) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const announce = useAnnounce();
    const rerun = useRerunStep(workspaceId, ticket.projectId, ticket.number);
    const node = ticket.nodes.find(({ id }) => id === nodeId);
    const agent = node?.kind === 'agent';
    const session = sessionOf(ticket, nodeId);
    const [mode, setMode] = useState<RerunMode>(session !== null ? 'resume' : 'fresh');
    const [note, setNote] = useState('');
    const name = useId();
    const step = titleOnMap(ticket, nodeId);
    const confirm = () => {
        rerun.mutate(
            { nodeId: kind === 'restart' ? null : nodeId, mode, note: agent ? note : '' },
            {
                onSuccess: () => {
                    announce(t(`rerun.${kind}.done`, { step }), { snackbar: 'ok' });
                    onOpenChange(false);
                },
                onError: () => announce(t('rerun.failed'), { snackbar: 'err' }),
            },
        );
    };
    return (
        <>
            <DialogHeader className="gap-1.5 px-5 pt-5">
                <DialogTitle className="text-h2">{t(`rerun.${kind}.title`, { step })}</DialogTitle>
                <DialogDescription className="text-text-2">
                    {t(`rerun.${kind}.body`, { step })}
                    {kind === 'runFrom' && ticket.status === 'done'
                        ? ` ${t('rerun.runFrom.reopens')}`
                        : ''}
                </DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-4 px-5 py-[1.125rem]">
                {kind === 'runFrom' && (
                    <Alert variant="info">
                        <AlertDescription className="text-body">
                            {t('rerun.runFrom.branch')}
                        </AlertDescription>
                    </Alert>
                )}
                {agent && (
                    <fieldset className="flex flex-col gap-2">
                        <legend className="mb-2 text-small font-medium">
                            {t('rerun.session.legend')}
                        </legend>
                        <label
                            className={`${CHOICE_CARD} ${session === null ? 'cursor-not-allowed opacity-60' : ''}`}
                        >
                            <input
                                type="radio"
                                className="sr-only"
                                name={name}
                                value="resume"
                                checked={mode === 'resume'}
                                disabled={session === null}
                                onChange={() => setMode('resume')}
                            />
                            <History
                                aria-hidden="true"
                                className="mt-0.5 size-4 flex-none text-text-2"
                            />
                            <span className="flex flex-col gap-0.5">
                                <span className="font-semibold">{t('rerun.session.resume')}</span>
                                <span className="text-small text-muted-foreground">
                                    {session === null
                                        ? t('rerun.session.noSession')
                                        : t('rerun.session.resumeText')}
                                </span>
                            </span>
                        </label>
                        <label className={CHOICE_CARD}>
                            <input
                                type="radio"
                                className="sr-only"
                                name={name}
                                value="fresh"
                                checked={mode === 'fresh'}
                                onChange={() => setMode('fresh')}
                            />
                            <Sparkles
                                aria-hidden="true"
                                className="mt-0.5 size-4 flex-none text-text-2"
                            />
                            <span className="flex flex-col gap-0.5">
                                <span className="font-semibold">{t('rerun.session.fresh')}</span>
                                <span className="text-small text-muted-foreground">
                                    {t('rerun.session.freshText')}
                                </span>
                            </span>
                        </label>
                    </fieldset>
                )}
                {agent && (
                    <Field label={t('rerun.note.label')} description={t('rerun.note.hint')}>
                        <textarea
                            rows={3}
                            maxLength={4000}
                            className={TEXTAREA}
                            placeholder={t('rerun.note.placeholder')}
                            value={note}
                            onChange={(event) => setNote(event.target.value)}
                        />
                    </Field>
                )}
            </DialogBody>
            <DialogFooter className="flex-wrap items-center gap-2 border-t border-line px-5 py-3.5">
                <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
                    {t('cancel')}
                </Button>
                <Button type="button" loading={rerun.isPending} onClick={confirm}>
                    <RotateCcw aria-hidden="true" />
                    {t(`rerun.${kind}.confirm`)}
                </Button>
            </DialogFooter>
        </>
    );
}
