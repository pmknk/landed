import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
    Instruction,
    LibraryErrorCode,
    UpdateInstructionInput,
    type Agent,
} from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    Button,
    Field,
    Input,
} from '@landed/design-system';
import {
    ApiError,
    COMMON_NAMESPACE,
    LoadFailed,
    TranslatedMarkdownEditor,
    useAnnounce,
    useApiClient,
    useDocumentTitle,
    usePageBreadcrumb,
} from '@landed/web-shell';
import { Bot, Trash2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import { HelpMeWrite } from '../../../entities/write-help';
import {
    INSTRUCTION_QUERY_ROOT,
    InstructionIcon,
    instructionPath,
    instructionQueries,
} from '../../../entities/instruction';
import { useFileIo, useLandedFiles, useTransferFileActions } from '../../../features/transfer-item';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
import { ItemActionsMenu } from '../../../shared/ui/ItemActionsMenu';
import { Code } from '../../../shared/ui/Code';
import { EditorSection } from '../../../shared/ui/EditorSection';
import { RailCard } from '../../../shared/ui/RailCard';
import { VersionsPanel } from '../../../shared/ui/VersionsPanel';

const NOT_FOUND = 404;
const CONFLICT = 409;

type Failure = 'invalid' | 'conflict' | 'nameTaken' | 'failed';

export interface InstructionEditorPageProps {
    readonly workspaceId: string;
    readonly instructionId: string;
}

/**
 * `/instructions/$instructionId`: a Landed instruction's editor — its name (a rule file's
 * name) and its Markdown text with a preview — saved as its next version, with its versions,
 * the agents that attach it, Delete and "Copy to…" / "Move to…" for an Owner or an Admin. A
 * Member sees it read-only. Titled "<name> – Instructions – Landed".
 */
export function InstructionEditorPage({ workspaceId, instructionId }: InstructionEditorPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const navigate = useNavigate();
    const canEdit = useCanEditLibrary();
    const [loadCount, setLoadCount] = useState(0);
    const instruction = useQuery({
        ...instructionQueries.detail(api, workspaceId, instructionId),
        staleTime: Infinity,
    });
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const name = instruction.data?.name;
    useDocumentTitle(name ? t('instruction.title', { name }) : t('instructions.title'));
    usePageBreadcrumb(
        name
            ? [
                  { label: tCommon('workspaceNav.instructions'), to: '/instructions' },
                  { label: name, to: `/instructions/${instructionId}` },
              ]
            : undefined,
    );
    const back = () => void navigate({ to: '/instructions' });

    if (instruction.data && agents.data) {
        return (
            <InstructionEditor
                key={`${instruction.data.id}:${loadCount}`}
                workspaceId={workspaceId}
                instruction={instruction.data}
                agents={agents.data.agents}
                canEdit={canEdit}
                onCancel={back}
                onDeleted={back}
                onReload={() => {
                    void instruction.refetch().then(() => setLoadCount((count) => count + 1));
                }}
            />
        );
    }
    if (instruction.error instanceof ApiError && instruction.error.status === NOT_FOUND) {
        return (
            <div className="flex flex-col items-start gap-3">
                <h1 className="text-h1">{tCommon('notFound.heading')}</h1>
                <p className="text-muted-foreground">{t('instruction.notFound')}</p>
                <Button asChild variant="secondary">
                    <Link to="/instructions">{t('instruction.back')}</Link>
                </Button>
            </div>
        );
    }
    if (instruction.isError || agents.isError) {
        return (
            <LoadFailed
                onRetry={() => {
                    void instruction.refetch();
                    void agents.refetch();
                }}
            />
        );
    }
    return (
        <div aria-busy="true" className="flex flex-col gap-4">
            <p className="sr-only">{tCommon('pending')}</p>
            <span aria-hidden="true" className="m-skel h-14 w-80 rounded-box" />
            <span aria-hidden="true" className="m-skel h-64 w-full rounded-box" />
        </div>
    );
}

interface InstructionEditorProps {
    readonly workspaceId: string;
    readonly instruction: Instruction;
    readonly agents: readonly Agent[];
    readonly canEdit: boolean;
    readonly onCancel: () => void;
    readonly onDeleted: () => void;
    readonly onReload: () => void;
}

function InstructionEditor({
    workspaceId,
    instruction,
    agents,
    canEdit,
    onCancel,
    onDeleted,
    onReload,
}: InstructionEditorProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const queryClient = useQueryClient();
    const titleId = useId();
    const [current, setCurrent] = useState(instruction);
    const [draftName, setDraftName] = useState(instruction.name);
    const [body, setBody] = useState(instruction.body);
    const [failure, setFailure] = useState<Failure | null>(null);
    const failureRef = useRef<HTMLDivElement>(null);
    const io = useFileIo(workspaceId, 'instruction', useLandedFiles(workspaceId, 'instruction'));
    const copy = io.copies?.find((one) => one.key === `landed:${current.id}`);
    const dirty = draftName !== current.name || body !== current.body;
    const transfer = useTransferFileActions({
        workspaceId,
        io,
        copy: io.ready && !dirty ? copy : undefined,
        canMove: false,
    });
    const [deleteOpen, setDeleteOpen] = useState(false);
    const usedBy = agents.filter((agent) =>
        agent.instructionRefs.some(
            (ref) => ref.kind === 'landed' && ref.instructionId === current.id,
        ),
    );
    const save = useMutation({
        mutationFn: (input: UpdateInstructionInput) =>
            api.put(instructionPath(workspaceId, current.id), input, Instruction),
        onSuccess: (saved) => {
            queryClient.setQueryData(
                instructionQueries.detail(api, workspaceId, saved.id).queryKey,
                saved,
            );
            void queryClient.invalidateQueries({ queryKey: INSTRUCTION_QUERY_ROOT });
        },
    });
    const remove = useMutation({
        mutationFn: () => api.delete(instructionPath(workspaceId, current.id)),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: INSTRUCTION_QUERY_ROOT }),
    });

    function fail(next: Failure): void {
        setFailure(next);
        requestAnimationFrame(() => failureRef.current?.focus());
    }

    async function submit(): Promise<void> {
        if (save.isPending || !canEdit) return;
        setFailure(null);
        const input = UpdateInstructionInput.safeParse({
            name: draftName,
            body,
            version: current.version,
        });
        if (!input.success) return fail('invalid');
        try {
            const saved = await save.mutateAsync(input.data);
            setCurrent(saved);
            setDraftName(saved.name);
            setBody(saved.body);
            announce(t('instruction.saved', { name: saved.name }), { snackbar: 'ok' });
        } catch (error) {
            if (!(error instanceof ApiError)) return fail('failed');
            if (error.code === LibraryErrorCode.enum.InstructionNameTaken) return fail('nameTaken');
            if (error.status === CONFLICT) return fail('conflict');
            fail('failed');
        }
    }

    const nameError =
        failure === 'nameTaken'
            ? t('instruction.nameTaken')
            : failure === 'invalid' && !/^[A-Za-z0-9._-]+$/.test(draftName.trim())
              ? t('instruction.nameRule')
              : undefined;

    return (
        <form
            noValidate
            aria-labelledby={titleId}
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
            className="grid gap-x-8 gap-y-6 min-[75rem]:grid-cols-[minmax(0,1fr)_19rem]"
        >
            <header className="flex flex-wrap items-center gap-4 border-b border-line pb-5 min-[75rem]:col-span-2">
                <InstructionIcon size="lg" />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-caption font-semibold tracking-[0.06em] text-warn-text uppercase">
                        {t('instruction.eyebrow')}
                    </span>
                    <h1
                        id={titleId}
                        className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]"
                    >
                        {current.name}{' '}
                        <span className="text-body font-normal text-muted-foreground">
                            {t('instruction.version', { version: current.version })}
                        </span>
                    </h1>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="secondary" onClick={onCancel}>
                        {t('cancel')}
                    </Button>
                    {canEdit && (
                        <Button
                            type="submit"
                            disabled={!dirty}
                            loading={save.isPending}
                            loadingLabel={t('instruction.saving')}
                        >
                            {t('instruction.save')}
                        </Button>
                    )}
                    {canEdit && (
                        <>
                            <ItemActionsMenu
                                actions={[
                                    ...transfer.actions,
                                    {
                                        key: 'delete',
                                        label: t('instruction.delete'),
                                        icon: <Trash2 aria-hidden="true" />,
                                        onSelect: () => setDeleteOpen(true),
                                        destructive: true,
                                    },
                                ]}
                            />
                            {transfer.dialog}
                            <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                                <AlertDialogContent>
                                    <AlertDialogHeader>
                                        <AlertDialogTitle>
                                            {t('instruction.deleteTitle', { name: current.name })}
                                        </AlertDialogTitle>
                                        <AlertDialogDescription>
                                            {t('instruction.deleteText', { count: usedBy.length })}
                                        </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter>
                                        <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                                        <AlertDialogAction
                                            variant="destructive"
                                            loading={remove.isPending}
                                            onClick={(event) => {
                                                event.preventDefault();
                                                remove.mutate(undefined, {
                                                    onSuccess: () => {
                                                        announce(
                                                            t('instruction.deleted', {
                                                                name: current.name,
                                                            }),
                                                            { snackbar: 'ok' },
                                                        );
                                                        onDeleted();
                                                    },
                                                    onError: () =>
                                                        announce(t('failed'), { snackbar: 'err' }),
                                                });
                                            }}
                                        >
                                            {t('instruction.delete')}
                                        </AlertDialogAction>
                                    </AlertDialogFooter>
                                </AlertDialogContent>
                            </AlertDialog>
                        </>
                    )}
                </div>
            </header>

            <div className="flex min-w-0 flex-col">
                {!canEdit && (
                    <Alert className="mb-4">
                        <AlertDescription>{t('readOnly')}</AlertDescription>
                    </Alert>
                )}
                {failure !== null && (
                    <div ref={failureRef} tabIndex={-1} className="mb-4 outline-none">
                        <Alert variant="err" role="alert">
                            <AlertDescription>
                                {failure === 'conflict' ? (
                                    <span className="flex flex-wrap items-center gap-2">
                                        {t('instruction.conflict')}
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="secondary"
                                            onClick={onReload}
                                        >
                                            {t('instruction.reload')}
                                        </Button>
                                    </span>
                                ) : (
                                    t(
                                        failure === 'nameTaken'
                                            ? 'instruction.nameTaken'
                                            : failure === 'invalid'
                                              ? 'instruction.invalid'
                                              : 'failed',
                                    )
                                )}
                            </AlertDescription>
                        </Alert>
                    </div>
                )}
                <EditorSection title={t('instruction.about')} text={t('instruction.aboutText')}>
                    <Field label={t('instruction.name')} error={nameError}>
                        <Input
                            value={draftName}
                            readOnly={!canEdit}
                            autoComplete="off"
                            spellCheck={false}
                            className="font-mono"
                            onChange={(event) => setDraftName(event.target.value)}
                        />
                    </Field>
                    <p className="text-small text-muted-foreground">
                        <Trans
                            t={t}
                            i18nKey="instruction.nameHint"
                            values={{ path: `.claude/rules/${draftName.trim() || '…'}.md` }}
                            components={{ code: <Code /> }}
                        />
                    </p>
                </EditorSection>
                <EditorSection title={t('instruction.body')} text={t('instruction.bodyText')}>
                    <Field
                        label={t('instruction.body')}
                        labelHidden
                        labelAction={
                            <HelpMeWrite
                                workspaceId={workspaceId}
                                field="instructionBody"
                                fieldLabel={t('instruction.body')}
                                disabled={!canEdit}
                                getValue={() => body}
                                getContext={() => [{ label: 'Rule name', value: draftName }]}
                                onApply={setBody}
                            />
                        }
                    >
                        <TranslatedMarkdownEditor
                            editor="code"
                            kind="instruction-body"
                            defaultMode="split"
                            fieldLabel={t('instruction.body')}
                            rows={20}
                            value={body}
                            readOnly={!canEdit}
                            onValueChange={setBody}
                        />
                    </Field>
                </EditorSection>
            </div>

            <aside aria-label={t('instruction.rail')} className="flex min-w-0 flex-col gap-4">
                <RailCard title={t('skill.usedBy')}>
                    {usedBy.length > 0 ? (
                        <ul className="flex flex-col gap-2">
                            {usedBy.map((agent) => (
                                <li key={agent.id} className="flex items-center gap-2">
                                    <Bot aria-hidden="true" className="size-4 text-warn-text" />
                                    <Link
                                        to="/agents/$agentId"
                                        params={{ agentId: agent.id }}
                                        className="text-link underline underline-offset-3"
                                    >
                                        {agent.name}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="text-small text-muted-foreground">
                            {t('instruction.usedByEmpty')}
                        </p>
                    )}
                </RailCard>
                <RailCard title={t('instruction.inRuns')}>
                    <p className="text-small text-text-2">{t('instruction.inRunsText')}</p>
                </RailCard>
                <VersionsPanel
                    workspaceId={workspaceId}
                    kind="instruction"
                    itemId={current.id}
                    current={current}
                    schema={Instruction}
                    canRestore={canEdit}
                    dirty={dirty}
                    onRestored={(restored) => {
                        setCurrent(restored);
                        setDraftName(restored.name);
                        setBody(restored.body);
                        void queryClient.invalidateQueries({ queryKey: INSTRUCTION_QUERY_ROOT });
                    }}
                />
            </aside>
        </form>
    );
}
