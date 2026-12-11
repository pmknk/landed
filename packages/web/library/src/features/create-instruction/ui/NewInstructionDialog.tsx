import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
    CLAUDE_MD,
    CreateInstructionInput,
    Instruction,
    InstructionFileName,
    LibraryErrorCode,
    repoPathOf,
} from '@landed/contracts';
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
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
    Spinner,
} from '@landed/design-system';
import { ApiError, useAnnounce, useApiClient } from '@landed/web-shell';
import { useId, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { INSTRUCTION_QUERY_ROOT, instructionsPath } from '../../../entities/instruction';
import { LIBRARY_INDEX_ROOT, skillIndexQueries } from '../../../entities/skill';
import { useRepoWorkerPicker, writeRepoItem } from '../../../entities/test-run';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { Code } from '../../../shared/ui/Code';

const LANDED_PLACE = 'landed';

export interface NewInstructionDialogProps {
    readonly workspaceId: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** A Landed instruction was made: opens its editor. */
    readonly onCreated: (instruction: Instruction) => void;
    /** A pull request adds it to a repository: opens it there. */
    readonly onCreatedInRepo: (target: { repositoryId: string; name: string }) => void;
}

/**
 * "New instruction": its name and where it is saved — in Landed (opens its editor), or in a
 * repository through a pull request from `landed/instructions-<name>` (a rule of
 * `.claude/rules/`, or the root `CLAUDE.md` when named so).
 */
export function NewInstructionDialog(props: NewInstructionDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
            <DialogContent closeLabel={t('close')} className="max-w-[36rem] gap-0 p-0">
                {props.open && (
                    <NewInstructionForm {...props} close={() => props.onOpenChange(false)} />
                )}
            </DialogContent>
        </Dialog>
    );
}

function NewInstructionForm({
    workspaceId,
    onCreated,
    onCreatedInRepo,
    close,
}: NewInstructionDialogProps & { readonly close: () => void }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const queryClient = useQueryClient();
    const [name, setName] = useState('');
    const [place, setPlace] = useState(LANDED_PLACE);
    const [error, setError] = useState<string | null>(null);
    const [nameError, setNameError] = useState<string | null>(null);
    const [status, setStatus] = useState<string | null>(null);
    const [sending, setSending] = useState(false);
    const placeId = useId();
    const hintId = useId();
    const repositories = useQuery(skillIndexQueries.repositories(api, workspaceId));
    const pickWorker = useRepoWorkerPicker(workspaceId);
    const inRepo = place !== LANDED_PLACE;
    const repoWorker = inRepo ? pickWorker(place) : null;
    const create = useMutation({
        mutationFn: (input: CreateInstructionInput) =>
            api.post(instructionsPath(workspaceId), input, Instruction),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: INSTRUCTION_QUERY_ROOT }),
    });
    const trimmed = name.trim();
    const body = `# ${trimmed || t('newInstruction.placeholder')}\n\n`;

    async function submit(): Promise<void> {
        if (sending || create.isPending) return;
        setError(null);
        setNameError(null);
        if (inRepo) {
            const parsed = InstructionFileName.safeParse(trimmed);
            if (!parsed.success) return setNameError(t('newInstruction.nameRule'));
            if (repoWorker === null) return;
            setSending(true);
            try {
                const item = { kind: 'instruction', name: parsed.data } as const;
                const result = await writeRepoItem(
                    api,
                    workspaceId,
                    { repositoryId: place, workerId: repoWorker },
                    {
                        item,
                        files: [{ path: 'file', content: body, executable: false, blob: null }],
                        title: t('transferFile.commitAdd', {
                            kind: t('fileKind.instruction'),
                            name: parsed.data,
                        }),
                        body: t('repoFile.prBody', { path: repoPathOf(item) }),
                        openPr: true,
                        draft: false,
                        remote: 'origin',
                        tokenSecret: 'GITHUB_TOKEN',
                    },
                    setStatus,
                );
                await queryClient.invalidateQueries({ queryKey: LIBRARY_INDEX_ROOT });
                announce(
                    result.pr?.number != null
                        ? t('newInstruction.repoCreated', { number: result.pr.number })
                        : t('repoEdit.pushed', { branch: result.branch }),
                    { snackbar: 'ok' },
                );
                close();
                onCreatedInRepo({ repositoryId: place, name: parsed.data });
            } catch (caught) {
                setError(caught instanceof Error ? caught.message : t('failed'));
            } finally {
                setSending(false);
            }
            return;
        }
        const input = CreateInstructionInput.safeParse({ name: trimmed, body });
        if (!input.success) return setNameError(t('instruction.nameRule'));
        try {
            const made = await create.mutateAsync(input.data);
            announce(t('newInstruction.created', { name: made.name }), { snackbar: 'ok' });
            close();
            onCreated(made);
        } catch (caught) {
            if (
                caught instanceof ApiError &&
                caught.code === LibraryErrorCode.enum.InstructionNameTaken
            ) {
                setNameError(t('instruction.nameTaken'));
            } else {
                setError(t('failed'));
            }
        }
    }

    const path = inRepo
        ? repoPathOf({
              kind: 'instruction',
              name: InstructionFileName.safeParse(trimmed).success ? trimmed : '…',
          })
        : null;

    return (
        <form
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
        >
            <DialogHeader className="gap-1 px-6 pt-6">
                <DialogTitle className="text-h2">{t('newInstruction.title')}</DialogTitle>
                <DialogDescription>{t('newInstruction.description')}</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-5 px-6 py-5">
                <Field
                    label={t('instruction.name')}
                    error={nameError ?? undefined}
                    description={
                        inRepo
                            ? t('newInstruction.repoNameHint', { claudeMd: CLAUDE_MD })
                            : t('newInstruction.nameHint')
                    }
                >
                    <Input
                        value={name}
                        autoComplete="off"
                        spellCheck={false}
                        className="font-mono"
                        placeholder={t('newInstruction.placeholder')}
                        onChange={(event) => setName(event.target.value)}
                    />
                </Field>
                <div className="flex flex-col gap-1.5">
                    <span id={placeId} className="text-label">
                        {t('newSkill.saveIn')}
                    </span>
                    <Select value={place} onValueChange={setPlace}>
                        <SelectTrigger aria-labelledby={placeId} aria-describedby={hintId}>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={LANDED_PLACE}>
                                {t('newSkill.saveInLanded')}
                            </SelectItem>
                            {(repositories.data?.repositories ?? []).map((repository) => (
                                <SelectItem key={repository.id} value={repository.id}>
                                    {t('newSkill.saveInRepo', {
                                        repository: repository.name || repository.key,
                                    })}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <p
                        id={hintId}
                        className={
                            inRepo && repoWorker === null
                                ? 'text-small text-err-text'
                                : 'text-small text-muted-foreground'
                        }
                    >
                        {!inRepo ? (
                            t('newInstruction.landedHint')
                        ) : repoWorker === null ? (
                            t('repoEdit.noWorker')
                        ) : (
                            <Trans
                                t={t}
                                i18nKey="newInstruction.repoHint"
                                values={{ path }}
                                components={{ code: <Code /> }}
                            />
                        )}
                    </p>
                </div>
                {sending && (
                    <p role="status" className="flex items-center gap-2 text-text-2">
                        <Spinner className="size-4 text-info-text" />
                        <span>{status ?? t('repoEdit.saving')}</span>
                    </p>
                )}
                {error && (
                    <Alert variant="err" role="alert">
                        <AlertDescription className="[overflow-wrap:anywhere]">
                            {error}
                        </AlertDescription>
                    </Alert>
                )}
            </DialogBody>
            <DialogFooter className="border-t border-line px-6 py-4">
                <Button type="button" variant="secondary" onClick={close}>
                    {t('cancel')}
                </Button>
                <Button
                    type="submit"
                    disabled={trimmed === '' || (inRepo && repoWorker === null)}
                    loading={create.isPending || sending}
                    loadingLabel=""
                >
                    {inRepo ? t('newSkill.openPr') : t('newInstruction.create')}
                </Button>
            </DialogFooter>
        </form>
    );
}
