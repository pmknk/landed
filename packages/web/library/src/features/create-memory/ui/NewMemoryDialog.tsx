import {
    CreateMemoryInput,
    LibraryErrorCode,
    MAX_MEMORY_DESCRIPTION_LENGTH,
    memoryNameOf,
    memoryScopeKey,
    type Memory,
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
import { MemoryScopeSelect, useMemoryMutations, useMemoryScopes } from '../../../entities/memory';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { TEXTAREA } from '../../../shared/ui/text-styles';

export interface NewMemoryDialogProps {
    readonly workspaceId: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** It was made: opens its editor. */
    readonly onCreated: (memory: Memory) => void;
}

/**
 * "New memory": its name, scope and description; it is made approved with a heading for a
 * body, and its editor opens for the rest.
 */
export function NewMemoryDialog(props: NewMemoryDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
            <DialogContent closeLabel={t('close')} className="max-w-[34rem] gap-0 p-0">
                {props.open && <NewMemoryForm {...props} close={() => props.onOpenChange(false)} />}
            </DialogContent>
        </Dialog>
    );
}

function NewMemoryForm({
    workspaceId,
    onCreated,
    close,
}: NewMemoryDialogProps & { readonly close: () => void }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const scopes = useMemoryScopes(workspaceId);
    const { create } = useMemoryMutations(workspaceId);
    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [scope, setScope] = useState(memoryScopeKey({ kind: 'workspace' }));
    const [nameError, setNameError] = useState<string | null>(null);
    const [descriptionError, setDescriptionError] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    async function submit(): Promise<void> {
        if (create.isPending) return;
        setNameError(null);
        setDescriptionError(null);
        setError(null);
        const slug = memoryNameOf(name);
        const input = CreateMemoryInput.safeParse({
            name: slug,
            description,
            body: `# ${slug}\n\n`,
            scope: scopes.scopeOf(scope) ?? { kind: 'workspace' },
        });
        if (!input.success) {
            const fields = new Set(input.error.issues.map((issue) => issue.path[0]));
            if (fields.has('name')) setNameError(t('memory.nameRule'));
            if (fields.has('description')) setDescriptionError(t('memory.descriptionRule'));
            return;
        }
        try {
            const made = await create.mutateAsync(input.data);
            announce(t('memory.created', { name: made.name }), { snackbar: 'ok' });
            close();
            onCreated(made);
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

    const slug = memoryNameOf(name);
    return (
        <form
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
        >
            <DialogHeader className="gap-1 px-6 pt-6">
                <DialogTitle className="text-h2">{t('memory.newTitle')}</DialogTitle>
                <DialogDescription>{t('memory.newText')}</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-5 px-6 py-5">
                <Field
                    label={t('memory.name')}
                    error={nameError ?? undefined}
                    description={
                        slug && slug !== name.trim()
                            ? t('memory.savedAs', { name: slug })
                            : t('memory.nameHint')
                    }
                >
                    <Input
                        value={name}
                        autoComplete="off"
                        spellCheck={false}
                        className="font-mono"
                        placeholder="payments-staging"
                        onChange={(event) => setName(event.target.value)}
                    />
                </Field>
                <MemoryScopeSelect
                    label={t('memory.scopeLabel')}
                    options={scopes.options}
                    value={scope}
                    onValueChange={setScope}
                />
                <Field
                    label={t('memory.description')}
                    error={descriptionError ?? undefined}
                    description={t('memory.descriptionHint')}
                >
                    <textarea
                        className={TEXTAREA}
                        rows={3}
                        maxLength={MAX_MEMORY_DESCRIPTION_LENGTH}
                        value={description}
                        onChange={(event) => setDescription(event.target.value)}
                    />
                </Field>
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
                <Button
                    type="submit"
                    loading={create.isPending}
                    loadingLabel={t('memory.creating')}
                >
                    {t('memory.create')}
                </Button>
            </DialogFooter>
        </form>
    );
}
