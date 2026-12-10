import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
    CreateTicketInput,
    TicketErrorCode,
    hasBlockAfterStart,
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
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { HelpMeWrite } from '@landed/web-library';
import { pipelineQueries } from '@landed/web-pipeline';
import { TICKET_TYPE_TONE } from '@landed/web-projects';
import { ApiError, issueMessage, useAnnounce, useApiClient } from '@landed/web-shell';
import { ArrowRight, FileText, Play } from 'lucide-react';
import { Fragment, useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { LabelsInput } from '../../../shared/ui/LabelsInput';
import { NodeKindIcon } from '../../../shared/ui/NodeKindIcon';
import { TEXTAREA } from '../../../shared/ui/text-styles';
import { useCreateTicket } from '../api/create-ticket.mutation';
import { useEditDraft } from '../api/edit-draft.mutation';
import { mainPathOf } from '../model/pipeline-path';

const BODY = 'flex flex-col gap-4 px-5 py-[1.125rem]';
const FOOTER = 'border-t border-line px-5 py-3.5';
/** The type select's value for a ticket without a type. */
const NO_TYPE = '__none';

type TicketFormValues = z.input<typeof CreateTicketInput>;

export interface NewTicketDialogProps {
    readonly workspaceId: string;
    readonly project: Project;
    /** The name of the worker the ticket runs on. */
    readonly workerName: string | null;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** Once it is created (started, or saved as a draft), e.g. to open it. */
    readonly onCreated: (ticket: TicketDetail) => void;
    /** A draft to edit instead: its fields, saved with "Save draft". */
    readonly draft?: TicketDetail;
}

/**
 * "New ticket": where it runs, its title, type and labels and what should change, then the
 * blocks of the pipeline it will pass. "Create and start" starts it at once; "Save as draft"
 * keeps it until someone starts it. A pipeline that is not saved or has problems, or a project
 * without a worker, is said in words with a way to fix it. With `draft`, it is "Edit draft".
 */
export function NewTicketDialog({
    workspaceId,
    project,
    workerName,
    open,
    onOpenChange,
    onCreated,
    draft,
}: NewTicketDialogProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('cancel')} className="max-w-[37.5rem] gap-0 p-0">
                <DialogHeader className="gap-1.5 px-5 pt-5">
                    <DialogTitle className="text-h2">
                        {draft
                            ? t('newTicket.editTitle', { key: draft.key })
                            : t('newTicket.title')}
                    </DialogTitle>
                    <DialogDescription className="text-text-2">
                        {workerName
                            ? t('newTicket.runsOn', { project: project.name, worker: workerName })
                            : project.name}
                    </DialogDescription>
                </DialogHeader>
                {open && (
                    <TicketForm
                        workspaceId={workspaceId}
                        project={project}
                        draft={draft}
                        close={() => onOpenChange(false)}
                        onCreated={onCreated}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

type Refusal =
    | typeof TicketErrorCode.enum.PipelineNotReady
    | typeof TicketErrorCode.enum.ProjectNeedsWorker
    | typeof TicketErrorCode.enum.UnknownTicketType
    | 'failed';

function TicketForm({
    workspaceId,
    project,
    draft,
    close,
    onCreated,
}: {
    readonly workspaceId: string;
    readonly project: Project;
    readonly draft: TicketDetail | undefined;
    readonly close: () => void;
    readonly onCreated: (ticket: TicketDetail) => void;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const typeId = useId();
    const labelsId = useId();
    const labelsHintId = useId();
    const cannotRunId = useId();
    const create = useCreateTicket(workspaceId, project.id);
    const edit = useEditDraft(workspaceId, project.id, draft?.number ?? 0);
    const pipeline = useQuery(pipelineQueries.detail(api, workspaceId, project.id));
    const [refusal, setRefusal] = useState<Refusal | null>(null);
    const [starting, setStarting] = useState(true);
    const form = useForm<TicketFormValues, unknown, CreateTicketInput>({
        resolver: zodResolver(CreateTicketInput),
        defaultValues: {
            title: draft?.title ?? '',
            description: draft?.description ?? '',
            type: draft?.type ?? null,
            labels: draft ? [...draft.labels] : [],
            start: true,
        },
        shouldFocusError: true,
    });
    const { errors } = form.formState;
    const errorOf = (field: 'title' | 'description') => {
        const error = errors[field];
        return error
            ? issueMessage(TICKETS_NAMESPACE, { path: [field], code: String(error.type) })
            : undefined;
    };
    const pending = create.isPending || edit.isPending;

    const save = (start: boolean) =>
        form.handleSubmit(async (values) => {
            if (pending) return;
            setRefusal(null);
            setStarting(start);
            try {
                if (draft) {
                    await edit.mutateAsync({
                        title: values.title,
                        description: values.description,
                        type: values.type,
                        labels: values.labels,
                    });
                    announce(t('newTicket.saved', { key: draft.key }), { snackbar: 'ok' });
                    close();
                    return;
                }
                const ticket = await create.mutateAsync({ ...values, start });
                announce(
                    t(start ? 'newTicket.created' : 'newTicket.createdDraft', {
                        key: ticket.key,
                    }),
                    { snackbar: 'ok' },
                );
                close();
                onCreated(ticket);
            } catch (error) {
                const code = error instanceof ApiError ? error.code : undefined;
                setRefusal(
                    code === TicketErrorCode.enum.PipelineNotReady ||
                        code === TicketErrorCode.enum.ProjectNeedsWorker ||
                        code === TicketErrorCode.enum.UnknownTicketType
                        ? code
                        : 'failed',
                );
            }
        });

    const path = pipeline.data?.graph ? mainPathOf(pipeline.data.graph) : null;
    const pipelineHref = `/projects/${encodeURIComponent(project.id)}/pipeline`;
    const types = project.ticketTypes;
    /** What "Help me write" is told about the ticket: the project and the other fields. */
    const contextOf = (forDescription: boolean) => {
        const values = form.getValues();
        return [
            { label: 'Project', value: project.name },
            {
                label: 'Repositories',
                value: project.repositories
                    .map(({ key, name }) => (name && name !== key ? `${name} (${key})` : key))
                    .join(', '),
            },
            forDescription
                ? { label: 'Ticket title', value: values.title }
                : { label: 'What should change', value: (values.description ?? '').slice(0, 4000) },
            { label: 'Type', value: values.type ?? '' },
            { label: 'Labels', value: (values.labels ?? []).join(', ') },
        ].filter(({ value }) => value.trim() !== '');
    };
    // Nothing would run: no pipeline saved, or nothing wired to its entry point.
    const cannotRun: 'noPipeline' | 'noBlocks' | null = !pipeline.data
        ? null
        : pipeline.data.graph === null
          ? 'noPipeline'
          : hasBlockAfterStart(pipeline.data.graph)
            ? null
            : 'noBlocks';

    return (
        <form
            noValidate
            onSubmit={(event) => {
                if (draft === undefined && cannotRun !== null) {
                    event.preventDefault();
                    return;
                }
                void save(draft === undefined)(event);
            }}
        >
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
                <Field
                    label={t('newTicket.titleLabel')}
                    error={errorOf('title')}
                    labelAction={
                        <HelpMeWrite
                            workspaceId={workspaceId}
                            projectId={project.id}
                            preferredWorkerId={project.workerId}
                            field="ticketTitle"
                            fieldLabel={t('newTicket.titleLabel')}
                            getValue={() => form.getValues('title')}
                            getContext={() => contextOf(false)}
                            onApply={(text) =>
                                form.setValue('title', text.replace(/\s*\n\s*/g, ' ').trim(), {
                                    shouldDirty: true,
                                })
                            }
                        />
                    }
                >
                    <Input
                        type="text"
                        autoComplete="off"
                        placeholder={t('newTicket.titlePlaceholder')}
                        {...form.register('title')}
                    />
                </Field>
                <div className="grid items-start gap-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor={typeId} className="font-medium">
                            {t('newTicket.type')}
                        </label>
                        <Controller
                            control={form.control}
                            name="type"
                            render={({ field }) => (
                                <Select
                                    value={field.value ?? NO_TYPE}
                                    onValueChange={(value) =>
                                        field.onChange(value === NO_TYPE ? null : value)
                                    }
                                >
                                    <SelectTrigger id={typeId} onBlur={field.onBlur}>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value={NO_TYPE}>
                                            {t('newTicket.noType')}
                                        </SelectItem>
                                        {types.map((type) => (
                                            <SelectItem key={type.name} value={type.name}>
                                                <span className="inline-flex items-center gap-2">
                                                    <span
                                                        aria-hidden="true"
                                                        className={`size-2.5 rounded-full border ${
                                                            type.color
                                                                ? TICKET_TYPE_TONE[type.color]
                                                                : 'border-line-3'
                                                        }`}
                                                    />
                                                    {type.name}
                                                </span>
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            )}
                        />
                    </div>
                    <div className="flex min-w-0 flex-col gap-1.5">
                        <label htmlFor={labelsId} className="font-medium">
                            {t('newTicket.labels')}
                        </label>
                        <Controller
                            control={form.control}
                            name="labels"
                            render={({ field }) => (
                                <LabelsInput
                                    id={labelsId}
                                    value={field.value ?? []}
                                    describedBy={labelsHintId}
                                    onChange={field.onChange}
                                />
                            )}
                        />
                        <p id={labelsHintId} className="text-small text-muted-foreground">
                            {t('newTicket.labelsHint')}
                        </p>
                    </div>
                </div>
                <Field
                    label={t('newTicket.description')}
                    description={t('newTicket.descriptionHint')}
                    error={errorOf('description')}
                    labelAction={
                        <HelpMeWrite
                            workspaceId={workspaceId}
                            projectId={project.id}
                            preferredWorkerId={project.workerId}
                            canReadCode
                            field="ticketDescription"
                            fieldLabel={t('newTicket.description')}
                            getValue={() => form.getValues('description') ?? ''}
                            getContext={() => contextOf(true)}
                            onApply={(text) =>
                                form.setValue('description', text, { shouldDirty: true })
                            }
                        />
                    }
                >
                    <textarea
                        rows={6}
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
                {cannotRun !== null && (
                    <p
                        id={cannotRunId}
                        className="rounded-ctl bg-warn-bg px-3.5 py-3 text-small text-warn-text"
                    >
                        {t(`newTicket.${cannotRun}`)}{' '}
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
                {draft ? (
                    <Button type="submit" loading={edit.isPending} loadingLabel="">
                        {t('newTicket.save')}
                    </Button>
                ) : (
                    <>
                        <Button
                            type="button"
                            variant="secondary"
                            loading={create.isPending && !starting}
                            loadingLabel=""
                            onClick={(event) => void save(false)(event)}
                        >
                            <FileText aria-hidden="true" />
                            {t('newTicket.saveDraft')}
                        </Button>
                        <Button
                            type="submit"
                            loading={create.isPending && starting}
                            loadingLabel=""
                            disabled={cannotRun !== null}
                            aria-describedby={cannotRun !== null ? cannotRunId : undefined}
                        >
                            <Play aria-hidden="true" />
                            {t('newTicket.create')}
                        </Button>
                    </>
                )}
            </DialogFooter>
        </form>
    );
}
