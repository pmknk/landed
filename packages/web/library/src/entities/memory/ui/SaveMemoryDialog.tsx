import {
    CreateMemoryInput,
    LibraryErrorCode,
    looksLikeSecret,
    MAX_MEMORY_DESCRIPTION_LENGTH,
    memoryNameOf,
    memoryScopeKey,
    type Memory,
    type MemoryScope,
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
} from '@landed/design-system';
import { ApiError, useAnnounce } from '@landed/web-shell';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { CODE_TEXTAREA, TEXTAREA } from '../../../shared/ui/text-styles';
import { useMemoryMutations } from '../api/memory.mutations';
import { useMemoryScopes } from '../model/useMemoryScopes';
import { MemoryScopeSelect } from './MemoryScopeSelect';

/** What "Save as memory" starts with. */
export interface MemoryDraft {
    readonly name: string;
    readonly description: string;
    readonly body: string;
    readonly scope: MemoryScope;
}

export interface SaveMemoryDialogProps {
    readonly workspaceId: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** The fields it starts with, e.g. from a run's output. */
    readonly initial: MemoryDraft;
    readonly onSaved?: (memory: Memory) => void;
}

/**
 * "Save as memory": a name, scope, description and text, prefilled by the caller, saved as an
 * approved memory. Text that looks like a key or a token is warned about, not refused.
 */
export function SaveMemoryDialog(props: SaveMemoryDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
            <DialogContent closeLabel={t('close')} className="max-w-[40rem] gap-0 p-0">
                {props.open && <SaveForm {...props} close={() => props.onOpenChange(false)} />}
            </DialogContent>
        </Dialog>
    );
}

function SaveForm({
    workspaceId,
    initial,
    onSaved,
    close,
}: SaveMemoryDialogProps & { readonly close: () => void }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const scopes = useMemoryScopes(workspaceId);
    const { create } = useMemoryMutations(workspaceId);
    const [name, setName] = useState(memoryNameOf(initial.name));
    const [scope, setScope] = useState(memoryScopeKey(initial.scope));
    const [description, setDescription] = useState(
        initial.description.slice(0, MAX_MEMORY_DESCRIPTION_LENGTH),
    );
    const [body, setBody] = useState(initial.body);
    const [nameError, setNameError] = useState<string | null>(null);
    const [descriptionError, setDescriptionError] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const secret = looksLikeSecret(body) || looksLikeSecret(description);

    async function submit(): Promise<void> {
        if (create.isPending) return;
        setNameError(null);
        setDescriptionError(null);
        setError(null);
        const input = CreateMemoryInput.safeParse({
            name: memoryNameOf(name),
            description,
            body,
            scope: scopes.scopeOf(scope) ?? initial.scope,
        });
        if (!input.success) {
            const fields = new Set(input.error.issues.map((issue) => issue.path[0]));
            if (fields.has('name')) setNameError(t('memory.nameRule'));
            if (fields.has('description')) setDescriptionError(t('memory.descriptionRule'));
            if (fields.has('body')) setError(t('memory.invalid'));
            return;
        }
        try {
            const made = await create.mutateAsync(input.data);
            announce(
                secret
                    ? t('memory.savedWithSecret', { name: made.name })
                    : t('memory.created', { name: made.name }),
                { snackbar: secret ? 'info' : 'ok' },
            );
            close();
            onSaved?.(made);
        } catch (caught) {
            if (
                caught instanceof ApiError &&
                caught.code === LibraryErrorCode.enum.MemoryNameTaken
            ) {
                setNameError(t('memory.nameTaken'));
            } else {
                setError(t('failed'));
            }
        }
    }

    return (
        <form
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
        >
            <DialogHeader className="gap-1 px-6 pt-6">
                <DialogTitle className="text-h2">{t('saveMemory.title')}</DialogTitle>
                <DialogDescription>{t('saveMemory.text')}</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-4 px-6 py-5">
                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_13rem]">
                    <Field label={t('memory.name')} error={nameError ?? undefined}>
                        <Input
                            value={name}
                            autoComplete="off"
                            spellCheck={false}
                            className="font-mono"
                            onChange={(event) => setName(event.target.value)}
                        />
                    </Field>
                    <MemoryScopeSelect
                        label={t('memory.scopeLabel')}
                        options={scopes.options}
                        value={scope}
                        onValueChange={setScope}
                    />
                </div>
                <Field
                    label={t('memory.description')}
                    error={descriptionError ?? undefined}
                    description={t('memory.descriptionHint')}
                >
                    <textarea
                        className={TEXTAREA}
                        rows={2}
                        maxLength={MAX_MEMORY_DESCRIPTION_LENGTH}
                        value={description}
                        onChange={(event) => setDescription(event.target.value)}
                    />
                </Field>
                <Field label={t('memory.body')} description={t('memory.bodyHint')}>
                    <textarea
                        className={CODE_TEXTAREA}
                        rows={9}
                        value={body}
                        onChange={(event) => setBody(event.target.value)}
                    />
                </Field>
                {secret && (
                    <Alert variant="warn">
                        <AlertDescription>{t('memory.secretWarning')}</AlertDescription>
                    </Alert>
                )}
                {error && (
                    <Alert variant="err" role="alert">
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                )}
            </DialogBody>
            <DialogFooter className="border-t border-line px-6 py-4">
                <Button type="button" variant="secondary" onClick={close}>
                    {t('cancel')}
                </Button>
                <Button type="submit" loading={create.isPending} loadingLabel={t('memory.saving')}>
                    {t('saveMemory.save')}
                </Button>
            </DialogFooter>
        </form>
    );
}
