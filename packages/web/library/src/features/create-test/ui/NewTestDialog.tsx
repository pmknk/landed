import {
    NEW_TEST_MARKDOWN,
    TestingErrorCode,
    parseTestMarkdown,
    type TestCase,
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
} from '@landed/design-system';
import { ApiError, TranslatedMarkdownEditor, useAnnounce } from '@landed/web-shell';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTestMutations } from '../../../entities/test';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

export interface NewTestDialogProps {
    readonly workspaceId: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** It was made: opens its page. */
    readonly onCreated: (test: TestCase) => void;
}

/**
 * "New test": the test's Markdown in the skills' editor (front matter, steps, expected
 * results), from a template; what keeps it from saving (no id, no title) is said under it.
 */
export function NewTestDialog(props: NewTestDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
            <DialogContent closeLabel={t('close')} className="max-w-[52rem] gap-0 p-0">
                {props.open && <NewTestForm {...props} close={() => props.onOpenChange(false)} />}
            </DialogContent>
        </Dialog>
    );
}

function NewTestForm({
    workspaceId,
    onCreated,
    close,
}: NewTestDialogProps & { readonly close: () => void }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const { create } = useTestMutations(workspaceId);
    const [markdown, setMarkdown] = useState(NEW_TEST_MARKDOWN);
    const [error, setError] = useState<string | null>(null);
    const problems = parseTestMarkdown(markdown).problems;

    async function submit(): Promise<void> {
        if (create.isPending || problems.length > 0) return;
        setError(null);
        try {
            const made = await create.mutateAsync({ markdown, script: null });
            announce(t('tests.created', { key: made.key }), { snackbar: 'ok' });
            close();
            onCreated(made);
        } catch (caught) {
            setError(
                caught instanceof ApiError && caught.code === TestingErrorCode.enum.TestKeyTaken
                    ? t('tests.keyTaken')
                    : t('failed'),
            );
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
                <DialogTitle className="text-h2">{t('tests.newTitle')}</DialogTitle>
                <DialogDescription>{t('tests.newText')}</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-4 px-6 py-5">
                <TranslatedMarkdownEditor
                    editor="code"
                    kind="test"
                    defaultMode="write"
                    fieldLabel={t('tests.markdown')}
                    rows={20}
                    frontmatter
                    value={markdown}
                    onValueChange={setMarkdown}
                />
                {problems.length > 0 && (
                    <ul className="flex flex-col gap-1 text-small text-warn-text">
                        {problems.map((problem) => (
                            <li key={problem}>{problem}</li>
                        ))}
                    </ul>
                )}
                {error !== null && (
                    <Alert variant="err">
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                )}
            </DialogBody>
            <DialogFooter className="px-6 pb-6">
                <Button type="button" variant="secondary" onClick={close}>
                    {t('cancel')}
                </Button>
                <Button type="submit" disabled={problems.length > 0} loading={create.isPending}>
                    {t('tests.create')}
                </Button>
            </DialogFooter>
        </form>
    );
}
