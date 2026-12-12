import { useQueryClient } from '@tanstack/react-query';
import {
    CLAUDE_MD,
    InstructionFileName,
    repoPathOf,
    type ItemKey,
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
import { useAnnounce, useApiClient } from '@landed/web-shell';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_INDEX_ROOT, useFileItemCatalog } from '../../../entities/skill';
import { RepoPicker, writeRepoItem, type RepoPlace } from '../../../entities/test-run';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { NATIVE_CHOICE } from '../../../shared/ui/text-styles';
import { TextDiff } from '../../../shared/ui/TextDiff';

type Target = 'claudeMd' | 'rule';

export interface PromoteMemoryDialogProps {
    readonly workspaceId: string;
    readonly memory: Memory;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
}

/**
 * "Promote to rule": a repository, and where in it the memory goes — added to the end of its
 * `CLAUDE.md`, or as a rule of `.claude/rules/<file>.md` — with the change as a diff, written
 * on a worker on a `landed/instructions-*` branch with a pull request that names the memory.
 */
export function PromoteMemoryDialog(props: PromoteMemoryDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
            <DialogContent closeLabel={t('close')} className="max-w-[44rem] gap-0 p-0">
                {props.open && <PromoteForm {...props} close={() => props.onOpenChange(false)} />}
            </DialogContent>
        </Dialog>
    );
}

/** The memory's text as a rule: its body, without trailing blank lines. */
const ruleTextOf = (memory: Memory): string => `${memory.body.trimEnd()}\n`;

function PromoteForm({
    workspaceId,
    memory,
    close,
}: PromoteMemoryDialogProps & { readonly close: () => void }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const queryClient = useQueryClient();
    const groupId = useId();
    const catalog = useFileItemCatalog(workspaceId, 'instruction');
    const [place, setPlace] = useState<RepoPlace>({ repositoryId: null, workerId: null });
    const [target, setTarget] = useState<Target>('claudeMd');
    const [file, setFile] = useState(memory.name);
    const [status, setStatus] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [sending, setSending] = useState(false);
    const fileName = file.trim().replace(/\.md$/, '');
    const fileValid = target === 'claudeMd' || InstructionFileName.safeParse(fileName).success;
    const item: ItemKey = {
        kind: 'instruction',
        name: target === 'claudeMd' ? CLAUDE_MD : fileName || memory.name,
    };
    const existing = catalog.rows?.find(
        (row) =>
            row.location === 'repo' &&
            row.placeId === place.repositoryId &&
            row.item.kind === 'instruction' &&
            row.item.name === item.name,
    );
    const before = existing?.content ?? '';
    const after =
        target === 'claudeMd' && before.trim() !== ''
            ? `${before.trimEnd()}\n\n${ruleTextOf(memory)}`
            : ruleTextOf(memory);
    const path = repoPathOf(item);

    async function submit(): Promise<void> {
        if (sending || place.repositoryId === null || place.workerId === null || !fileValid) {
            return;
        }
        setError(null);
        setSending(true);
        try {
            const result = await writeRepoItem(
                api,
                workspaceId,
                { repositoryId: place.repositoryId, workerId: place.workerId },
                {
                    item,
                    files: [{ path: 'file', content: after, executable: false, blob: null }],
                    title: t('promoteMemory.commit', { name: memory.name, path }),
                    body: t('promoteMemory.prBody', {
                        name: memory.name,
                        description: memory.description,
                        path,
                    }),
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
                    ? t('promoteMemory.opened', { number: result.pr.number })
                    : t('repoEdit.pushed', { branch: result.branch }),
                { snackbar: 'ok' },
            );
            close();
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : t('failed'));
        } finally {
            setSending(false);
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
                <DialogTitle className="text-h2">
                    {t('promoteMemory.title', { name: memory.name })}
                </DialogTitle>
                <DialogDescription>{t('promoteMemory.text')}</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-5 px-6 py-5">
                <RepoPicker
                    workspaceId={workspaceId}
                    value={place}
                    onChange={setPlace}
                    disabled={sending}
                />
                <fieldset className="flex flex-col gap-2" aria-describedby={groupId}>
                    <legend className="mb-1.5 text-label">{t('promoteMemory.target')}</legend>
                    <label className="flex items-start gap-2.5">
                        <input
                            type="radio"
                            name="promote-target"
                            className={NATIVE_CHOICE}
                            checked={target === 'claudeMd'}
                            disabled={sending}
                            onChange={() => setTarget('claudeMd')}
                        />
                        <span className="flex flex-col">
                            <span className="font-mono text-mono-sm">{CLAUDE_MD}</span>
                            <span className="text-small text-muted-foreground">
                                {t('promoteMemory.claudeMdText')}
                            </span>
                        </span>
                    </label>
                    <label className="flex items-start gap-2.5">
                        <input
                            type="radio"
                            name="promote-target"
                            className={NATIVE_CHOICE}
                            checked={target === 'rule'}
                            disabled={sending}
                            onChange={() => setTarget('rule')}
                        />
                        <span className="flex flex-col">
                            <span className="font-mono text-mono-sm">
                                .claude/rules/&lt;file&gt;.md
                            </span>
                            <span className="text-small text-muted-foreground">
                                {t('promoteMemory.ruleText')}
                            </span>
                        </span>
                    </label>
                    <p id={groupId} className="sr-only">
                        {t('promoteMemory.text')}
                    </p>
                </fieldset>
                {target === 'rule' && (
                    <Field
                        label={t('promoteMemory.file')}
                        error={fileValid ? undefined : t('newInstruction.nameRule')}
                        description={t('promoteMemory.fileHint', { path })}
                    >
                        <Input
                            value={file}
                            autoComplete="off"
                            spellCheck={false}
                            className="font-mono"
                            disabled={sending}
                            onChange={(event) => setFile(event.target.value)}
                        />
                    </Field>
                )}
                <section className="flex flex-col gap-1.5" aria-label={t('promoteMemory.diff')}>
                    <p className="text-label">
                        {t('promoteMemory.diff')}{' '}
                        <span className="font-mono text-mono-sm font-normal text-muted-foreground">
                            {path}
                            {existing === undefined && ` · ${t('promoteMemory.newFile')}`}
                        </span>
                    </p>
                    <TextDiff before={before} after={after} className="max-h-72 overflow-y-auto" />
                </section>
                {status && sending && (
                    <p role="status" className="text-small text-muted-foreground">
                        {status}
                    </p>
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
                <Button
                    type="submit"
                    disabled={place.workerId === null || !fileValid}
                    loading={sending}
                    loadingLabel={t('promoteMemory.opening')}
                >
                    {t('promoteMemory.open')}
                </Button>
            </DialogFooter>
        </form>
    );
}
