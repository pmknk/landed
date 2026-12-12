import {
    changeBranchOf,
    repoPathOf,
    type ItemChange,
    type ItemKey,
    type RepoWriteResult,
} from '@landed/contracts';
import { Alert, AlertDescription, Button, Field, Spinner } from '@landed/design-system';
import { TranslatedMarkdownEditor, useApiClient } from '@landed/web-shell';
import { GitPullRequest } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { writeRepoItem } from '../../../entities/test-run';
import { HelpMeWrite } from '../../../entities/write-help';
import { fileParts, withBody } from '../../../shared/lib/file-head';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { ChangeCard } from '../../../shared/ui/ChangeCard';
import { Code } from '../../../shared/ui/Code';
import { EditorSection } from '../../../shared/ui/EditorSection';
import { RailCard } from '../../../shared/ui/RailCard';

/** The most a file edited here may hold, as the scans read files. */
const MAX_FILE_LENGTH = 512 * 1024;

export interface RepoFileEditorProps {
    readonly workspaceId: string;
    readonly repositoryId: string;
    readonly repositoryKey: string;
    readonly mainBranch: string;
    /** The agent or instruction file. */
    readonly item: ItemKey;
    /** Its text as it was read. */
    readonly initial: string;
    /** Where it was read from: the main branch, or the branch of a change waiting in its PR. */
    readonly readFrom: string;
    readonly change: ItemChange | undefined;
    /** The worker that writes it: online, with a folder of the repository. */
    readonly workerId: string | null;
    /** The page's icon. */
    readonly icon: ReactNode;
    readonly onCancel: () => void;
    readonly onSaved: (result: RepoWriteResult) => void;
}

/**
 * Editing an agent or instruction file of a repository as Markdown (frontmatter kept as
 * written). "Save as pull request" writes it on `landed/<kind>-<name>` — from the main branch,
 * or a new commit on top of the branch where it is — pushes that branch and opens (or
 * updates) its pull request, on a worker with a folder of the repository, with that worker's
 * own git and gh. Nothing is written to the main branch.
 */
export function RepoFileEditor({
    workspaceId,
    repositoryId,
    repositoryKey,
    mainBranch,
    item,
    initial,
    readFrom,
    change,
    workerId,
    icon,
    onCancel,
    onSaved,
}: RepoFileEditorProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const titleId = useId();
    const [text, setText] = useState(initial);
    const [saving, setSaving] = useState(false);
    const [status, setStatus] = useState<string | null>(null);
    const [failure, setFailure] = useState<string | null>(null);
    const failureRef = useRef<HTMLDivElement>(null);
    const path = repoPathOf(item);
    const branch = change?.branch ?? changeBranchOf(item);
    const tooLong = text.length > MAX_FILE_LENGTH;
    const kindLabel = t(`fileKind.${item.kind}`);

    function fail(message: string): void {
        setFailure(message);
        requestAnimationFrame(() => failureRef.current?.focus());
    }

    async function save(): Promise<void> {
        if (saving || workerId === null) return;
        setFailure(null);
        if (tooLong || text.trim() === '') return fail(t('repoFile.invalid'));
        setSaving(true);
        setStatus(null);
        try {
            const result = await writeRepoItem(
                api,
                workspaceId,
                { repositoryId, workerId },
                {
                    item,
                    files: [{ path: 'file', content: text, executable: false, blob: null }],
                    title: t('transferFile.commitUpdate', { kind: kindLabel, name: item.name }),
                    body: t('repoFile.prBody', { path }),
                    openPr: true,
                    draft: false,
                    remote: 'origin',
                    tokenSecret: 'GITHUB_TOKEN',
                },
                setStatus,
            );
            onSaved(result);
        } catch (error) {
            fail(error instanceof Error ? error.message : t('failed'));
        } finally {
            setSaving(false);
        }
    }

    return (
        <form
            noValidate
            aria-labelledby={titleId}
            onSubmit={(event) => {
                event.preventDefault();
                void save();
            }}
            className="grid gap-x-8 gap-y-6 min-[75rem]:grid-cols-[minmax(0,1fr)_19rem]"
        >
            <header className="flex flex-wrap items-center gap-4 border-b border-line pb-5 min-[75rem]:col-span-2">
                {icon}
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-caption font-semibold tracking-[0.06em] text-warn-text uppercase">
                        {t(`repoFile.eyebrow.${item.kind}`, { repository: repositoryKey })}
                    </span>
                    <h1
                        id={titleId}
                        className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]"
                    >
                        {item.name}
                    </h1>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="secondary" onClick={onCancel} disabled={saving}>
                        {t('cancel')}
                    </Button>
                    <Button
                        type="submit"
                        disabled={workerId === null || text === initial}
                        loading={saving}
                        loadingLabel={t('repoEdit.saving')}
                    >
                        <GitPullRequest aria-hidden="true" className="size-3.5!" />
                        {change
                            ? t('repoEdit.saveToPr', { number: change.pr?.number ?? '' })
                            : t('repoEdit.save')}
                    </Button>
                </div>
            </header>

            <div className="flex min-w-0 flex-col">
                <Alert className="mb-4">
                    <AlertDescription>
                        <Trans
                            t={t}
                            i18nKey="repoFile.how"
                            values={{ branch, main: mainBranch, from: readFrom }}
                            components={{ code: <Code /> }}
                        />
                    </AlertDescription>
                </Alert>
                {workerId === null && (
                    <Alert variant="warn" role="alert" className="mb-4">
                        <AlertDescription>{t('repoEdit.noWorker')}</AlertDescription>
                    </Alert>
                )}
                {saving && (
                    <p role="status" className="mb-4 flex items-center gap-2 text-text-2">
                        <Spinner className="size-4 text-info-text" />
                        <span>{status ?? t('repoEdit.saving')}</span>
                    </p>
                )}
                {failure && (
                    <div ref={failureRef} tabIndex={-1} className="mb-4 outline-none">
                        <Alert variant="err" role="alert">
                            <AlertDescription className="[overflow-wrap:anywhere] whitespace-pre-wrap">
                                {failure}
                            </AlertDescription>
                        </Alert>
                    </div>
                )}
                <EditorSection title={path} text={t(`repoFile.text.${item.kind}`)}>
                    <Field
                        label={path}
                        labelHidden
                        error={tooLong ? t('repoFile.invalid') : undefined}
                        labelAction={
                            <HelpMeWrite
                                workspaceId={workspaceId}
                                field={
                                    item.kind === 'agent' ? 'agentInstructions' : 'instructionBody'
                                }
                                fieldLabel={path}
                                disabled={saving}
                                preferredWorkerId={workerId}
                                getValue={() => fileParts(text).body}
                                getContext={() => [
                                    { label: 'File', value: path },
                                    {
                                        label: 'Front matter',
                                        value: fileParts(text).head.slice(0, 2000),
                                    },
                                ]}
                                onApply={(next) => setText((now) => withBody(now, next))}
                            />
                        }
                    >
                        <TranslatedMarkdownEditor
                            editor="code"
                            kind={item.kind === 'agent' ? 'agent-file' : 'instruction-file'}
                            defaultMode="write"
                            fieldLabel={path}
                            rows={22}
                            frontmatter
                            value={text}
                            onValueChange={setText}
                        />
                    </Field>
                </EditorSection>
            </div>

            <aside aria-label={t('repoEdit.about')} className="flex min-w-0 flex-col gap-4">
                {change && <ChangeCard change={change} />}
                <RailCard title={t('repoEdit.about')}>
                    <p className="text-small text-text-2">
                        <Trans
                            t={t}
                            i18nKey="repoEdit.aboutText"
                            values={{ branch }}
                            components={{ code: <Code /> }}
                        />
                    </p>
                </RailCard>
            </aside>
        </form>
    );
}
