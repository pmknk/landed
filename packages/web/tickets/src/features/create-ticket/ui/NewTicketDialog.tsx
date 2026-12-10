import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
    CreateTicketInput,
    TicketErrorCode,
    type Project,
    type TicketDetail,
} from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Button,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Field,
    Input,
} from '@landed/design-system';
import { pipelineQueries } from '@landed/web-pipeline';
import { ApiError, issueMessage, useAnnounce, useApiClient } from '@landed/web-shell';
import { ArrowRight, Play } from 'lucide-react';
import { Fragment, useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { NodeKindIcon } from '../../../shared/ui/NodeKindIcon';
import { TEXTAREA } from '../../../shared/ui/text-styles';
import { useCreateTicket } from '../api/create-ticket.mutation';
import { mainPathOf } from '../model/pipeline-path';

const BODY = 'flex flex-col gap-4 px-5 py-[1.125rem]';
const FOOTER = 'border-t border-line px-5 py-3.5';

type TicketFormValues = z.input<typeof CreateTicketInput>;

export interface NewTicketDialogProps {
    readonly workspaceId: string;
    readonly project: Project;
    /** The name of the worker the ticket runs on. */
    readonly workerName: string | null;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** Once it is created and started, e.g. to open it. */
    readonly onCreated: (ticket: TicketDetail) => void;
}

/**
 * "New ticket": where it runs, its title and what should change, then the blocks of the
 * pipeline it will pass. "Create and run" starts it at once. A pipeline that is not saved or
 * has problems, or a project without a worker, is said in words with a way to fix it.
 */
export function NewTicketDialog({
    workspaceId,
    project,
    workerName,
    open,
    onOpenChange,
    onCreated,
}: NewTicketDialogProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('cancel')} className="max-w-[37.5rem] gap-0 p-0">
                <DialogHeader className="gap-1.5 px-5 pt-5">
                    <DialogTitle className="text-h2">{t('newTicket.title')}</DialogTitle>
                    <DialogDescription className="text-text-2">
                        {workerName
                            ? t('newTicket.runsOn', { project: project.name, worker: workerName })
                            : project.name}
                    </DialogDescription>
                </DialogHeader>
                {open && (
                    <NewTicketForm
                        workspaceId={workspaceId}
                        project={project}
                        close={() => onOpenChange(false)}
                        onCreated={onCreated}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

function NewTicketForm({
    workspaceId,
    project,
    close,
    onCreated,
}: {
    readonly workspaceId: string;
    readonly project: Project;
    readonly close: () => void;
    readonly onCreated: (ticket: TicketDetail) => void;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const create = useCreateTicket(workspaceId, project.id);
    const pipeline = useQuery(pipelineQueries.detail(api, workspaceId, project.id));
    const [refusal, setRefusal] = useState<string | null>(null);
    const form = useForm<TicketFormValues, unknown, CreateTicketInput>({
        resolver: zodResolver(CreateTicketInput),
        defaultValues: { title: '', description: '' },
        shouldFocusError: true,
    });
    const { errors } = form.formState;
    const errorOf = (field: 'title' | 'description') => {
        const error = errors[field];
        return error
            ? issueMessage(TICKETS_NAMESPACE, { path: [field], code: String(error.type) })
            : undefined;
    };

    const createIfValid = form.handleSubmit(async (values) => {
        if (create.isPending) return;
        setRefusal(null);
        try {
            const ticket = await create.mutateAsync(values);
            announce(t('newTicket.created', { key: ticket.key }), { snackbar: 'ok' });
            close();
            onCreated(ticket);
        } catch (error) {
            const code = error instanceof ApiError ? error.code : undefined;
            setRefusal(
                code === TicketErrorCode.enum.PipelineNotReady ||
                    code === TicketErrorCode.enum.ProjectNeedsWorker
                    ? code
                    : 'failed',
            );
        }
    });

    function submit(event: FormEvent<HTMLFormElement>): void {
        void createIfValid(event);
    }

    const path = pipeline.data?.graph ? mainPathOf(pipeline.data.graph) : null;
    const pipelineHref = `/projects/${encodeURIComponent(project.id)}/pipeline`;

    return (
        <form noValidate onSubmit={submit}>
            <div className={BODY}>
                {refusal !== null && (
                    <Alert variant="err" className="border-err-line [&>svg]:size-4">
                        <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body text-err-text">
                            {t(`newTicket.refused.${refusal}`)}
                            {refusal === TicketErrorCode.enum.PipelineNotReady && (
                                <Link to={pipelineHref} onClick={close} className="text-link">
                                    {t('newTicket.openPipeline')}
                                </Link>
                            )}
                        </AlertDescription>
                    </Alert>
                )}
                <Field label={t('newTicket.titleLabel')} error={errorOf('title')}>
                    <Input
                        type="text"
                        autoComplete="off"
                        placeholder={t('newTicket.titlePlaceholder')}
                        {...form.register('title')}
                    />
                </Field>
                <Field
                    label={t('newTicket.description')}
                    description={t('newTicket.descriptionHint')}
                    error={errorOf('description')}
                >
                    <textarea
                        rows={7}
                        className={TEXTAREA}
                        placeholder={t('newTicket.descriptionPlaceholder')}
                        {...form.register('description')}
                    />
                </Field>
                {path !== null && path.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-text-2">
                        <span className="text-muted-foreground">{t('newTicket.pipeline')}</span>
                        <ol
                            aria-label={t('newTicket.pipelineLabel')}
                            className="contents list-none"
                        >
                            {path.map((node, index) => (
                                <Fragment key={node.id}>
                                    {index > 0 && (
                                        <ArrowRight
                                            aria-hidden="true"
                                            className="size-3.5 text-faint"
                                        />
                                    )}
                                    <li className="inline-flex items-center gap-1.5">
                                        <NodeKindIcon kind={node.kind} size="sm" />
                                        {node.title}
                                    </li>
                                </Fragment>
                            ))}
                        </ol>
                    </div>
                )}
                {pipeline.data && pipeline.data.graph === null && (
                    <p className="rounded-ctl bg-warn-bg px-3.5 py-3 text-small text-warn-text">
                        {t('newTicket.noPipeline')}{' '}
                        <Link to={pipelineHref} onClick={close} className="text-link">
                            {t('newTicket.openPipeline')}
                        </Link>
                    </p>
                )}
            </div>
            <DialogFooter className={FOOTER}>
                <Button type="button" variant="secondary" onClick={close}>
                    {t('cancel')}
                </Button>
                <Button type="submit" loading={create.isPending} loadingLabel="">
                    <Play aria-hidden="true" />
                    {t('newTicket.create')}
                </Button>
            </DialogFooter>
        </form>
    );
}
