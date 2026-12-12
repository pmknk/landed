import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
    CreateTicketInput,
    TicketErrorCode,
    hasBlockAfterStart,
    pickPipeline,
    type PipelinePickRule,
    type Project,
    type Repository,
    type TicketDetail,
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
    Field,
    Input,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
    SegmentedControl,
} from '@landed/design-system';
import { HelpMeWrite, MemoryPicker } from '@landed/web-library';
import { PipelineIcon, PipelineMiniMap, mapLabelOf, pipelineQueries } from '@landed/web-pipeline';
import { RepositoryPicker, repositoryQueries, TICKET_TYPE_TONE } from '@landed/web-projects';
import {
    ApiError,
    issueMessage,
    TranslatedMarkdownEditor,
    useAnnounce,
    useApiClient,
} from '@landed/web-shell';
import { FileText, Play } from 'lucide-react';
import { useId, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { LabelsInput } from '../../../shared/ui/LabelsInput';
import { useCreateTicket } from '../api/create-ticket.mutation';
import { useEditDraft } from '../api/edit-draft.mutation';

const BODY = 'flex flex-col gap-4 px-5 py-[1.125rem]';
const FOOTER = 'border-t border-line px-5 py-3.5';
/** The type select's value for a ticket without a type. */
const NO_TYPE = '__none';
/** Up to this many types are a segmented control; more are a select. */
const MAX_SEGMENTED_TYPES = 4;

type TicketFormValues = z.input<typeof CreateTicketInput>;

/** The ticket a new sub-ticket belongs to. */
export interface ParentTicket {
    readonly number: number;
    readonly key: string;
    readonly title: string;
}

export interface NewTicketDialogProps {
    readonly workspaceId: string;
    readonly project: Project;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** Once it is created (started, or saved as a draft), e.g. to open it. */
    readonly onCreated: (ticket: TicketDetail) => void;
    /** A draft to edit instead: its fields, saved with "Save draft". */
    readonly draft?: TicketDetail;
    /** The ticket a new ticket is a sub-ticket of ("Add sub-ticket"). */
    readonly parent?: ParentTicket;
    /** What a new ticket starts with, e.g. from a chat ("Turn into ticket"). */
    readonly prefill?: TicketPrefill;
}

/** The fields a new ticket starts with, and the chat it may keep ("Attach this chat"). */
export interface TicketPrefill {
    readonly title: string;
    readonly description: string;
    readonly memoryIds: readonly string[];
    /** The chat it is made from; "Attach this chat" (on by default) keeps it on the ticket. */
    readonly chat?: { readonly id: string; readonly title: string };
}

/**
 * "New ticket": its title, type and labels, the repositories it works in (the project's by
 * default) and what should change (a neutral "Description" when it has none), then the blocks
 * of the pipeline it will pass. "Starts: Automatically" creates and starts it at once; "Manually" keeps it
 * until someone starts it. A pipeline that is not saved or has problems is said in words with
 * a way to fix it. With `draft`, it is "Edit draft"; with `parent`, "New sub-ticket" of it.
 */
export function NewTicketDialog({
    workspaceId,
    project,
    open,
    onOpenChange,
    onCreated,
    draft,
    parent,
    prefill,
}: NewTicketDialogProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('cancel')} className="max-w-[37.5rem] gap-0 p-0">
                <DialogHeader className="gap-1.5 px-5 pt-5">
                    <DialogTitle className="text-h2">
                        {draft
                            ? t('newTicket.editTitle', { key: draft.key })
                            : parent
                              ? t('newTicket.subTitle')
                              : prefill?.chat
                                ? t('newTicket.fromChatTitle')
                                : t('newTicket.title')}
                    </DialogTitle>
                    <DialogDescription className="text-text-2">
                        {parent && !draft
                            ? t('newTicket.parentOf', {
                                  project: project.name,
                                  key: parent.key,
                                  title: parent.title,
                              })
                            : prefill?.chat && !draft
                              ? t('newTicket.fromChatText', { project: project.name })
                              : project.name}
                    </DialogDescription>
                </DialogHeader>
                {open && (
                    <TicketForm
                        workspaceId={workspaceId}
                        project={project}
                        draft={draft}
                        parentNumber={parent?.number ?? null}
                        prefill={draft ? undefined : prefill}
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
    | typeof TicketErrorCode.enum.UnknownRepository
    | typeof TicketErrorCode.enum.UnknownTicketType
    | typeof TicketErrorCode.enum.UnknownPipeline
    | typeof TicketErrorCode.enum.UnknownParentTicket
    | 'failed';

function TicketForm({
    workspaceId,
    project,
    draft,
    parentNumber,
    prefill,
    close,
    onCreated,
}: {
    readonly workspaceId: string;
    readonly project: Project;
    readonly draft: TicketDetail | undefined;
    readonly parentNumber: number | null;
    readonly prefill: TicketPrefill | undefined;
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
    const startHintId = useId();
    const create = useCreateTicket(workspaceId, project.id);
    const edit = useEditDraft(workspaceId, project.id, draft?.number ?? 0);
    const pipelineId = useId();
    const pipelineHintId = useId();
    const pipelines = useQuery(pipelineQueries.list(api, workspaceId, project.id));
    // The pipeline the person picked; null lets the project's rules pick it.
    const [chosenPipeline, setChosenPipeline] = useState<string | null>(null);
    const catalog = useQuery(repositoryQueries.list(api, workspaceId));
    const reposId = useId();
    const reposHintId = useId();
    const all = catalog.data?.repositories ?? [];
    const defaultKeys = keysOf(project.repositoryIds, all);
    // The repositories ticked, by key; null keeps the project's.
    const [repoKeys, setRepoKeys] = useState<readonly string[] | null>(
        draft ? [...draft.repos] : null,
    );
    const keys = repoKeys ?? defaultKeys;
    const chosen = keys.flatMap((key) => all.filter((repository) => repository.key === key));
    const withCode = draft ? keys.length > 0 : project.repositoryIds.length > 0;
    const preferredWorkerId = chosen[0]?.locations[0]?.workerId ?? null;
    const [refusal, setRefusal] = useState<Refusal | null>(null);
    const memoryLabelId = useId();
    const memoryHintId = useId();
    // The memories pinned on the new ticket: its agents get them in full. They go with the
    // create request, so they are saved before the ticket's first job can start.
    const [memoryIds, setMemoryIds] = useState<string[]>(() => [...(prefill?.memoryIds ?? [])]);
    const attachId = useId();
    const [attachChat, setAttachChat] = useState(true);
    const pinId = useId();
    // "Pin agent versions": off, each step takes the library's agent as it is then.
    const [pinAgents, setPinAgents] = useState(false);
    const [startMode, setStartMode] = useState<StartMode>(() => storedStartMode(project.id));
    const form = useForm<TicketFormValues, unknown, CreateTicketInput>({
        resolver: zodResolver(CreateTicketInput),
        defaultValues: {
            title: draft?.title ?? prefill?.title ?? '',
            description: draft?.description ?? prefill?.description ?? '',
            type: draft ? draft.type : (project.ticketTypes[0]?.name ?? null),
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
            try {
                if (draft) {
                    await edit.mutateAsync({
                        title: values.title,
                        description: values.description,
                        type: values.type,
                        labels: values.labels,
                        repos: [...keys],
                    });
                    announce(t('newTicket.saved', { key: draft.key }), { snackbar: 'ok' });
                    close();
                    return;
                }
                const ticket = await create.mutateAsync({
                    ...values,
                    pipelineId: effectivePipeline?.id ?? null,
                    parentNumber,
                    repos:
                        repoKeys === null || sameKeys(repoKeys, defaultKeys) ? null : [...repoKeys],
                    start,
                    memoryIds,
                    chatId: prefill?.chat && attachChat ? prefill.chat.id : null,
                    pinAgents,
                });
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
                        code === TicketErrorCode.enum.UnknownRepository ||
                        code === TicketErrorCode.enum.UnknownTicketType ||
                        code === TicketErrorCode.enum.UnknownPipeline ||
                        code === TicketErrorCode.enum.UnknownParentTicket
                        ? code
                        : 'failed',
                );
            }
        });

    const description = useWatch({ control: form.control, name: 'description' }) ?? '';
    const descriptionLabel = t(withCode ? 'newTicket.description' : 'newTicket.neutralLabel');
    const types = project.ticketTypes;
    const watchedType = useWatch({ control: form.control, name: 'type' }) ?? null;
    const watchedLabels = useWatch({ control: form.control, name: 'labels' }) ?? [];
    const list = pipelines.data;
    const picked = list
        ? pickPipeline(list, { type: watchedType, labels: watchedLabels, repos: keys })
        : null;
    const draftPipeline = draft?.pipelineId ?? null;
    const effectiveId = draftPipeline ?? chosenPipeline ?? picked?.pipelineId ?? null;
    const effectivePipeline = list?.pipelines.find(({ id }) => id === effectiveId) ?? null;
    const pipelineHint =
        draft !== undefined
            ? t('newTicket.pipelineOfDraft')
            : chosenPipeline !== null
              ? t('newTicket.pipelineChosen')
              : picked?.rule
                ? t('newTicket.pipelineByRule', { rule: ruleText(picked.rule) })
                : t('newTicket.pipelineDefault');
    const pipelineHref = effectivePipeline
        ? `/projects/${encodeURIComponent(project.id)}/pipelines/${encodeURIComponent(effectivePipeline.id)}`
        : `/projects/${encodeURIComponent(project.id)}/pipelines`;
    /** A rule as the hint quotes it: "Type is Bug". */
    function ruleText(rule: PipelinePickRule): string {
        return t(`newTicket.ruleKinds.${rule.condition.kind}`, { value: rule.condition.value });
    }
    /** What "Help me write" is told about the ticket: the project and the other fields. */
    const contextOf = (forDescription: boolean) => {
        const values = form.getValues();
        return [
            { label: 'Project', value: project.name },
            {
                label: 'Repositories',
                value: chosen
                    .map(({ key, name }) => (name && name !== key ? `${name} (${key})` : key))
                    .join(', '),
            },
            forDescription
                ? { label: 'Ticket title', value: values.title }
                : {
                      label: withCode ? 'What should change' : 'Description',
                      value: (values.description ?? '').slice(0, 4000),
                  },
            { label: 'Type', value: values.type ?? '' },
            { label: 'Labels', value: (values.labels ?? []).join(', ') },
        ].filter(({ value }) => value.trim() !== '');
    };
    // Nothing would run: the pipeline's map not saved, or nothing wired to its entry point.
    const cannotRun: 'noPipeline' | 'noBlocks' | null = !effectivePipeline
        ? null
        : effectivePipeline.graph === null
          ? 'noPipeline'
          : hasBlockAfterStart(effectivePipeline.graph)
            ? null
            : 'noBlocks';

    // A ticket that cannot run yet can only be created to start later.
    const mode: StartMode = cannotRun !== null ? 'manual' : startMode;
    const chooseMode = (next: string) => {
        if (next !== 'auto' && next !== 'manual') return;
        setStartMode(next);
        storeStartMode(project.id, next);
    };

    return (
        <form
            noValidate
            onSubmit={(event) => {
                void save(draft === undefined && mode === 'auto')(event);
            }}
        >
            <DialogBody className={BODY}>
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
                            preferredWorkerId={preferredWorkerId}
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
                <div className="grid items-start gap-4 sm:grid-cols-[auto_minmax(0,1fr)]">
                    {types.length > 0 && types.length <= MAX_SEGMENTED_TYPES ? (
                        <Controller
                            control={form.control}
                            name="type"
                            render={({ field }) => (
                                <SegmentedControl
                                    legend={t('newTicket.type')}
                                    options={types.map((type) => ({
                                        value: type.name,
                                        label: type.name,
                                    }))}
                                    value={field.value ?? ''}
                                    onValueChange={(value) => field.onChange(value)}
                                />
                            )}
                        />
                    ) : (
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
                    )}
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
                <div className="flex flex-col gap-1.5">
                    <span id={reposId} className="font-medium">
                        {t('newTicket.repos')}
                    </span>
                    <div role="group" aria-labelledby={reposId} aria-describedby={reposHintId}>
                        <RepositoryPicker
                            workspaceId={workspaceId}
                            value={chosen.map(({ id }) => id)}
                            onChange={(ids) =>
                                setRepoKeys(
                                    ids
                                        .flatMap((id) =>
                                            all.filter((repository) => repository.id === id),
                                        )
                                        .map(({ key }) => key),
                                )
                            }
                            canEdit
                        />
                    </div>
                    <p id={reposHintId} className="text-small text-muted-foreground">
                        {t('newTicket.reposHint')}
                    </p>
                </div>
                {!draft && (
                    <div className="flex flex-col gap-1.5">
                        <span id={memoryLabelId} className="font-medium">
                            {t('newTicket.memory')}{' '}
                            <span className="font-normal text-muted-foreground">
                                · {t('newTicket.optional')}
                            </span>
                        </span>
                        <div
                            role="group"
                            aria-labelledby={memoryLabelId}
                            aria-describedby={memoryHintId}
                        >
                            <MemoryPicker
                                workspaceId={workspaceId}
                                value={memoryIds}
                                onChange={setMemoryIds}
                                label={t('newTicket.memory')}
                                scopes={[
                                    { kind: 'project', projectId: project.id },
                                    ...keys.map((key) => ({
                                        kind: 'repository' as const,
                                        repositoryKey: key,
                                    })),
                                ]}
                            />
                        </div>
                        <p id={memoryHintId} className="text-small text-muted-foreground">
                            {t('newTicket.memoryHint')}
                        </p>
                    </div>
                )}
                {prefill?.chat && (
                    <Checkbox
                        id={attachId}
                        checked={attachChat}
                        onChange={(event) => setAttachChat(event.target.checked)}
                        label={t('newTicket.attachChat')}
                        description={t('newTicket.attachChatHint', { title: prefill.chat.title })}
                    />
                )}
                <div className="flex flex-col gap-1.5">
                    <label htmlFor={pipelineId} className="font-medium">
                        {t('newTicket.pipelineSelect')}
                    </label>
                    <Select
                        value={effectivePipeline?.id ?? ''}
                        disabled={draft !== undefined || !list}
                        onValueChange={(value) => setChosenPipeline(value)}
                    >
                        <SelectTrigger id={pipelineId} aria-describedby={pipelineHintId}>
                            <SelectValue placeholder="…" />
                        </SelectTrigger>
                        <SelectContent>
                            {(list?.pipelines ?? []).map((one) => (
                                <SelectItem key={one.id} value={one.id}>
                                    <span className="inline-flex items-center gap-2">
                                        <PipelineIcon pipeline={one} size="sm" />
                                        {one.name}
                                        {one.description && (
                                            <span className="text-muted-foreground">
                                                · {one.description}
                                            </span>
                                        )}
                                    </span>
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <p id={pipelineHintId} className="text-small text-muted-foreground">
                        {pipelineHint}
                    </p>
                    {effectivePipeline && (
                        <div className="overflow-hidden rounded-box border border-line bg-background px-2 py-1.5">
                            <PipelineMiniMap
                                graph={effectivePipeline.graph}
                                label={mapLabelOf(effectivePipeline.name, effectivePipeline.graph)}
                                className="h-20"
                            />
                        </div>
                    )}
                </div>
                <Field
                    label={descriptionLabel}
                    description={t(
                        withCode ? 'newTicket.descriptionHint' : 'newTicket.neutralHint',
                    )}
                    error={errorOf('description')}
                    labelAction={
                        <HelpMeWrite
                            workspaceId={workspaceId}
                            projectId={project.id}
                            preferredWorkerId={preferredWorkerId}
                            canReadCode={chosen.length > 0}
                            field="ticketDescription"
                            fieldLabel={descriptionLabel}
                            getValue={() => form.getValues('description') ?? ''}
                            getContext={() => contextOf(true)}
                            onApply={(text) =>
                                form.setValue('description', text, { shouldDirty: true })
                            }
                        />
                    }
                >
                    <TranslatedMarkdownEditor
                        kind="ticket-description"
                        fieldLabel={descriptionLabel}
                        rows={6}
                        placeholder={t(
                            withCode
                                ? 'newTicket.descriptionPlaceholder'
                                : 'newTicket.neutralPlaceholder',
                        )}
                        value={description}
                        onValueChange={(text) =>
                            form.setValue('description', text, { shouldDirty: true })
                        }
                    />
                </Field>
                {draft === undefined && (
                    <div className="flex flex-col gap-1.5">
                        <SegmentedControl
                            legend={t('newTicket.startLegend')}
                            options={[
                                {
                                    value: 'auto',
                                    label: t('newTicket.startAuto'),
                                    disabled: cannotRun !== null,
                                },
                                { value: 'manual', label: t('newTicket.startManual') },
                            ]}
                            value={mode}
                            onValueChange={chooseMode}
                            aria-describedby={startHintId}
                        />
                        <p id={startHintId} className="text-small text-muted-foreground">
                            {t(
                                mode === 'auto'
                                    ? 'newTicket.startAutoHint'
                                    : 'newTicket.startManualHint',
                            )}
                        </p>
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
                {draft === undefined && (
                    <details className="group rounded-box border border-line px-3.5 py-2.5">
                        <summary className="cursor-pointer font-medium select-none">
                            {t('newTicket.advanced')}
                        </summary>
                        <div className="pt-3">
                            <Checkbox
                                id={pinId}
                                checked={pinAgents}
                                onChange={(event) => setPinAgents(event.target.checked)}
                                label={t('pinAgents.label')}
                                description={t(
                                    parentNumber === null
                                        ? 'pinAgents.hint'
                                        : 'newTicket.pinAgentsParentHint',
                                )}
                            />
                        </div>
                    </details>
                )}
            </DialogBody>
            <DialogFooter className={FOOTER}>
                <Button type="button" variant="secondary" onClick={close}>
                    {t('cancel')}
                </Button>
                {draft ? (
                    <Button type="submit" loading={edit.isPending} loadingLabel="">
                        {t('newTicket.save')}
                    </Button>
                ) : (
                    <Button type="submit" loading={create.isPending} loadingLabel="">
                        {mode === 'auto' ? (
                            <Play aria-hidden="true" />
                        ) : (
                            <FileText aria-hidden="true" />
                        )}
                        {t(mode === 'auto' ? 'newTicket.create' : 'newTicket.createManual')}
                    </Button>
                )}
            </DialogFooter>
        </form>
    );
}

/** The keys of the repositories with these ids, in their order. */
function keysOf(ids: readonly string[], repositories: readonly Repository[]): string[] {
    return ids.flatMap((id) =>
        repositories.filter((repository) => repository.id === id).map(({ key }) => key),
    );
}

/** Whether two lists of keys are the same, in the same order. */
function sameKeys(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((key, index) => key === b[index]);
}

/** Whether a new ticket starts on the pipeline when it is created, or waits as a draft. */
type StartMode = 'auto' | 'manual';

const START_MODE_KEY = 'landed.ticket-start.';

/** The choice last made in this project on this browser; `auto` at first. */
function storedStartMode(projectId: string): StartMode {
    try {
        return window.localStorage.getItem(START_MODE_KEY + projectId) === 'manual'
            ? 'manual'
            : 'auto';
    } catch {
        return 'auto';
    }
}

function storeStartMode(projectId: string, mode: StartMode): void {
    try {
        window.localStorage.setItem(START_MODE_KEY + projectId, mode);
    } catch {
        // Storage may be unavailable (private mode); the choice then lasts for this dialog only.
    }
}
