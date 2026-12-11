import { MAX_BLOCK_DESCRIPTION_LENGTH, MAX_BLOCK_NAME_LENGTH, type Block } from '@landed/contracts';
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
import { useAnnounce } from '@landed/web-shell';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { TEXTAREA } from '../../../shared/ui/text-styles';
import { useCreateBlock } from '../api/create-block.mutation';
import { newSubPipelineBlock } from '../model/new-block';

export interface NewFlowDialogProps {
    readonly workspaceId: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** Once the flow exists, e.g. to open its editor. */
    readonly onCreated: (flow: Block) => void;
}

/**
 * "New flow": its name and what it does. "Create flow" saves it at once — its Input node
 * wired to one Output node, Done — and hands it on, to open its map.
 */
export function NewFlowDialog({ workspaceId, open, onOpenChange, onCreated }: NewFlowDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('close')} className="max-w-[32rem] gap-0 p-0">
                {open && (
                    <NewFlowForm
                        workspaceId={workspaceId}
                        close={() => onOpenChange(false)}
                        onCreated={onCreated}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

function NewFlowForm({
    workspaceId,
    close,
    onCreated,
}: {
    readonly workspaceId: string;
    readonly close: () => void;
    readonly onCreated: (flow: Block) => void;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const create = useCreateBlock(workspaceId);
    const [name, setName] = useState(t('newFlow.name'));
    const [description, setDescription] = useState('');
    const [missingName, setMissingName] = useState(false);
    const [failed, setFailed] = useState(false);

    async function submit(): Promise<void> {
        if (create.isPending) return;
        if (name.trim() === '') {
            setMissingName(true);
            return;
        }
        setFailed(false);
        const input = {
            ...newSubPipelineBlock({ name: name.trim(), okLabel: t('newBlock.doneLabel') }),
            description: description.trim(),
        };
        try {
            const flow = await create.mutateAsync(input);
            announce(t('newFlow.created', { name: flow.name }), { snackbar: 'ok' });
            close();
            onCreated(flow);
        } catch {
            setFailed(true);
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
                <DialogTitle className="text-h2">{t('newFlow.title')}</DialogTitle>
                <DialogDescription>{t('newFlow.description')}</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-4 px-6 py-5">
                {failed && (
                    <Alert variant="err">
                        <AlertDescription>{t('failed')}</AlertDescription>
                    </Alert>
                )}
                <Field
                    label={t('newFlow.nameLabel')}
                    required
                    error={missingName ? t('newFlow.nameMissing') : undefined}
                >
                    <Input
                        value={name}
                        maxLength={MAX_BLOCK_NAME_LENGTH}
                        autoComplete="off"
                        onChange={(event) => {
                            setName(event.target.value);
                            setMissingName(false);
                        }}
                    />
                </Field>
                <Field label={t('newFlow.whatItDoes')} description={t('newFlow.whatItDoesHint')}>
                    <textarea
                        rows={3}
                        value={description}
                        maxLength={MAX_BLOCK_DESCRIPTION_LENGTH}
                        className={TEXTAREA}
                        onChange={(event) => setDescription(event.target.value)}
                    />
                </Field>
            </DialogBody>
            <DialogFooter className="border-t border-line px-6 py-4">
                <Button type="button" variant="secondary" onClick={close}>
                    {t('cancel')}
                </Button>
                <Button
                    type="submit"
                    loading={create.isPending}
                    loadingLabel={t('newFlow.creating')}
                >
                    {t('newFlow.create')}
                </Button>
            </DialogFooter>
        </form>
    );
}
