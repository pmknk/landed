import {
    MAX_SKILL_TEXT_LENGTH,
    parseSkillMarkdown,
    SkillFile,
    type ItemChange,
    type RepoWriteResult,
} from '@landed/contracts';
import { Alert, AlertDescription, Button, Field, Spinner } from '@landed/design-system';
import { TranslatedMarkdownEditor, useApiClient } from '@landed/web-shell';
import { GitPullRequest } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { SkillIcon } from '../../../entities/skill';
import { writeRepoItem } from '../../../entities/test-run';
import { HelpMeWrite } from '../../../entities/write-help';
import { fileParts, withBody } from '../../../shared/lib/file-head';
import { SkillFilesField } from './SkillFilesField';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { itemFilesOfRaw } from '../../../shared/lib/item-files';
import { ChangeCard } from '../../../shared/ui/ChangeCard';
import { Code } from '../../../shared/ui/Code';
import { EditorSection } from '../../../shared/ui/EditorSection';
import { RailCard } from '../../../shared/ui/RailCard';

export interface RepoSkillEditorProps {
    readonly workspaceId: string;
    readonly repositoryId: string;
    /** `hortus`. */
    readonly repositoryKey: string;
    readonly mainBranch: string;
    readonly folder: string;
    /** The folder as it was read: SKILL.md's whole text and its other files. */
    readonly initial: { readonly skillMd: string; readonly files: readonly SkillFile[] };
    /** Where it was read from: the main branch, or the branch of a change waiting in its PR. */
    readonly readFrom: string;
    /** Landed's change of it, when one waits in a pull request. */
    readonly change: ItemChange | undefined;
    /** The worker that writes it: online, with a folder of the repository. */
    readonly workerId: string | null;
    readonly onCancel: () => void;
    readonly onSaved: (result: RepoWriteResult) => void;
}

/**
 * Editing a Repo skill: the same file tree editor as a Landed skill, on the folder as the
 * repository has it (SKILL.md edited whole, its frontmatter kept as written). "Save as pull
 * request" writes the whole folder on `landed/skill-<folder>` — made from the main branch, or
 * a new commit on top of the branch where it is — pushes that branch and opens (or updates)
 * its pull request, on a worker with a folder of the repository, with that worker's own git
 * and gh. Nothing is written to the main branch.
 */
export function RepoSkillEditor({
    workspaceId,
    repositoryId,
    repositoryKey,
    mainBranch,
    folder,
    initial,
    readFrom,
    change,
    workerId,
    onCancel,
    onSaved,
}: RepoSkillEditorProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const titleId = useId();
    const [skillMd, setSkillMd] = useState(initial.skillMd);
    const [files, setFiles] = useState<SkillFile[]>(() => initial.files.map((one) => ({ ...one })));
    const [saving, setSaving] = useState(false);
    const [status, setStatus] = useState<string | null>(null);
    const [failure, setFailure] = useState<string | null>(null);
    const failureRef = useRef<HTMLDivElement>(null);
    const branch = change?.branch ?? `landed/skill-${folder}`;
    const markdown = parseSkillMarkdown(skillMd);
    const tooLong = skillMd.length > MAX_SKILL_TEXT_LENGTH;
    const dirty =
        skillMd !== initial.skillMd || JSON.stringify(files) !== JSON.stringify(initial.files);

    function fail(message: string): void {
        setFailure(message);
        requestAnimationFrame(() => failureRef.current?.focus());
    }

    async function save(): Promise<void> {
        if (saving || workerId === null) return;
        setFailure(null);
        if (tooLong || skillMd.trim() === '') return fail(t('repoEdit.invalid'));
        setSaving(true);
        setStatus(null);
        try {
            const result = await writeRepoItem(
                api,
                workspaceId,
                { repositoryId, workerId },
                {
                    item: { kind: 'skill', name: folder },
                    files: itemFilesOfRaw(skillMd, files),
                    title: t('repoEdit.commitTitle', { folder }),
                    body: t('repoEdit.prBody', { folder, path: `.claude/skills/${folder}` }),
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
                <SkillIcon size="lg" />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-caption font-semibold tracking-[0.06em] text-warn-text uppercase">
                        {t('repoEdit.eyebrow', { repository: repositoryKey })}
                    </span>
                    <h1
                        id={titleId}
                        className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]"
                    >
                        {markdown.name ?? folder}
                    </h1>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="secondary" onClick={onCancel} disabled={saving}>
                        {t('cancel')}
                    </Button>
                    <Button
                        type="submit"
                        disabled={workerId === null || !dirty}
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
                            i18nKey="repoEdit.how"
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
                <EditorSection title={t('repoEdit.skillMd')} text={t('repoEdit.skillMdText')}>
                    <Field
                        label={t('repoEdit.skillMd')}
                        labelHidden
                        error={tooLong ? t('repoEdit.invalid') : undefined}
                        labelAction={
                            <HelpMeWrite
                                workspaceId={workspaceId}
                                field="skillBody"
                                fieldLabel={t('skill.instructions')}
                                disabled={saving}
                                preferredWorkerId={workerId}
                                getValue={() => fileParts(skillMd).body}
                                getContext={() => [
                                    { label: 'Skill name', value: markdown.name || folder },
                                    { label: 'When to use it', value: markdown.description ?? '' },
                                ]}
                                onApply={(text) => setSkillMd((now) => withBody(now, text))}
                            />
                        }
                    >
                        <TranslatedMarkdownEditor
                            editor="code"
                            kind="skill-body"
                            defaultMode="write"
                            fieldLabel={t('repoEdit.skillMd')}
                            rows={18}
                            frontmatter
                            value={skillMd}
                            onValueChange={setSkillMd}
                        />
                    </Field>
                </EditorSection>
                <EditorSection title={t('skill.files')} text={t('repoEdit.filesText')}>
                    <SkillFilesField
                        workspaceId={workspaceId}
                        folderName={folder}
                        body={markdown.body}
                        files={files}
                        onChange={setFiles}
                        readOnly={saving}
                    />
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
