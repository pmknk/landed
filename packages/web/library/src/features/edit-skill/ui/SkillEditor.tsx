import { Link } from '@tanstack/react-router';
import {
    LibraryErrorCode,
    SkillInvocation,
    UpdateSkillInput,
    type Agent,
    type SkillSettings,
    Skill,
    skillMarkdownOf,
} from '@landed/contracts';
import { Alert, AlertDescription, Badge, Button, Field, Input } from '@landed/design-system';
import { ApiError, TranslatedMarkdownEditor, useAnnounce } from '@landed/web-shell';
import { Bot, GitBranch, RefreshCw, Unlink, Upload } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { SkillIcon } from '../../../entities/skill';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { fieldErrorsOf, fieldMessage, type FieldErrors } from '../../../shared/lib/issue';
import { Code } from '../../../shared/ui/Code';
import { EditorSection } from '../../../shared/ui/EditorSection';
import { RailCard } from '../../../shared/ui/RailCard';
import { VersionsPanel } from '../../../shared/ui/VersionsPanel';
import { NATIVE_CHOICE, TEXTAREA } from '../../../shared/ui/text-styles';
import { SkillPickPanel } from '../../../entities/test-run';
import { useUpdateSkill } from '../api/update-skill.mutation';
import { SkillFilesField } from './SkillFilesField';
import { HelpMeWrite } from '../../../entities/write-help';
import { useRepositoryName } from '../../../entities/test-run';
import { SaveToRepoDialog } from './SaveToRepoDialog';
import { SyncSkillDialog } from './SyncSkillDialog';

const FORBIDDEN = 403;
const CONFLICT = 409;
const UNPROCESSABLE = 422;

/** Why the last save failed, when it did. */
type Failure = 'invalid' | 'conflict' | 'folderTaken' | 'notAllowed' | 'failed';

const FAILURE_MESSAGE: Record<Failure, string> = {
    invalid: 'skill.invalid',
    conflict: 'skill.conflict',
    folderTaken: 'skill.folderTaken',
    notAllowed: 'readOnly',
    failed: 'failed',
};

/** The settings a skill's editor starts from. */
function draftOf(skill: Skill): SkillSettings {
    return {
        name: skill.name,
        folderName: skill.folderName,
        description: skill.description,
        invocation: skill.invocation,
        body: skill.body,
        files: skill.files.map((file) => ({ ...file })),
    };
}

export interface SkillEditorProps {
    readonly workspaceId: string;
    /** The skill as last loaded. */
    readonly skill: Skill;
    /** The workspace's agents, for "Used by". */
    readonly agents: readonly Agent[];
    /** Only an Owner or an Admin may change it; anyone else sees it read-only. */
    readonly canEdit: boolean;
    /** Leaves the editor without saving. */
    readonly onCancel: () => void;
    /** Loads the skill again, after someone else saved it. */
    readonly onReload: () => void;
    /** More actions in the header, e.g. Delete. */
    readonly headerActions?: ReactNode;
}

/**
 * A skill's editor: its book, "Skill · workspace", its name and version, Cancel and "Save
 * skill"; then About (name, folder name, when to use it), Who can use it, the SKILL.md
 * instructions and the folder's other files; beside them, the agents that use it and that it
 * is Claude Code's format. Save checks the draft with the API's schema and saves on the
 * version that was loaded, so a save after someone else's is refused with "Reload". A Member
 * sees it read-only.
 */
export function SkillEditor({
    workspaceId,
    skill,
    agents,
    canEdit,
    onCancel,
    onReload,
    headerActions,
}: SkillEditorProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const update = useUpdateSkill(workspaceId, skill.id);
    const [saved, setSaved] = useState(skill);
    const [draft, setDraft] = useState<SkillSettings>(() => draftOf(skill));
    const [errors, setErrors] = useState<FieldErrors>({});
    const [failure, setFailure] = useState<Failure | null>(null);
    const failureRef = useRef<HTMLDivElement>(null);
    const titleId = useId();
    const invocationId = useId();
    const explicitHintId = useId();
    const source = saved.source;
    // A linked skill follows its repository's folder: it changes only through "Sync now".
    const readOnly = !canEdit || source !== null;
    const repository = useRepositoryName(workspaceId, source?.repositoryId ?? null);
    const [syncing, setSyncing] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [unlinkFailed, setUnlinkFailed] = useState(false);
    const usedBy = agents.filter((agent) => agent.skillIds.includes(skill.id));

    function change<K extends keyof SkillSettings>(key: K, value: SkillSettings[K]): void {
        setDraft((current) => ({ ...current, [key]: value }));
        if (errors[key] !== undefined) setErrors((current) => ({ ...current, [key]: undefined }));
    }

    function fail(reason: Failure): void {
        setFailure(reason);
        requestAnimationFrame(() => failureRef.current?.focus());
    }

    /** The skill as saved elsewhere (a sync, a link): the editor starts again from it. */
    function took(next: Skill): void {
        setSaved(next);
        setDraft(draftOf(next));
        setErrors({});
        setFailure(null);
    }

    async function unlink(): Promise<void> {
        if (update.isPending) return;
        setUnlinkFailed(false);
        try {
            took(
                await update.mutateAsync({
                    ...draftOf(saved),
                    version: saved.version,
                    source: null,
                }),
            );
            announce(t('repoLink.unlinked'), { snackbar: 'ok' });
        } catch {
            setUnlinkFailed(true);
        }
    }

    async function save(): Promise<void> {
        if (update.isPending || readOnly) return;
        setFailure(null);
        const parsed = UpdateSkillInput.safeParse({ ...draft, version: saved.version });
        if (!parsed.success) {
            setErrors(fieldErrorsOf(parsed.error));
            fail('invalid');
            return;
        }
        setErrors({});
        try {
            const next = await update.mutateAsync(parsed.data);
            setSaved(next);
            setDraft(draftOf(next));
            announce(t('skill.saved'), { snackbar: 'ok' });
        } catch (error) {
            if (!(error instanceof ApiError)) return fail('failed');
            if (error.code === LibraryErrorCode.enum.SkillFolderTaken) {
                setErrors({ folderName: t('skill.folderTaken') });
                return fail('folderTaken');
            }
            if (error.status === CONFLICT) return fail('conflict');
            if (error.status === FORBIDDEN) return fail('notAllowed');
            if (error.status === UNPROCESSABLE && error.fieldIssues.length > 0) {
                setErrors(
                    Object.fromEntries(
                        error.fieldIssues.map(({ path, code }) => {
                            const field = String(path[0] ?? '');
                            return [field, fieldMessage(field, code)];
                        }),
                    ),
                );
                return fail('invalid');
            }
            fail('failed');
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
                <div className="flex min-w-0 flex-1 flex-col">
                    <span className="text-caption font-semibold tracking-[0.06em] text-warn-text uppercase">
                        {source === null ? t('skill.eyebrow') : t('skill.eyebrowLinked')}
                    </span>
                    <div className="flex flex-wrap items-baseline gap-2">
                        <h1
                            id={titleId}
                            className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]"
                        >
                            {saved.name}
                        </h1>
                        <Badge>{t('skill.version', { version: saved.version })}</Badge>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {headerActions}
                    <Button type="button" variant="secondary" onClick={onCancel}>
                        {t('skill.cancel')}
                    </Button>
                    {canEdit && source === null && (
                        <Button
                            type="submit"
                            loading={update.isPending}
                            loadingLabel={t('skill.saving')}
                        >
                            {t('skill.save')}
                        </Button>
                    )}
                </div>
            </header>

            <div className="flex min-w-0 flex-col">
                {source !== null && (
                    <div className="mb-4 flex flex-col gap-3 rounded-panel border border-line bg-muted-bg px-4 py-3">
                        <p className="flex flex-wrap items-center gap-2 text-text">
                            <GitBranch aria-hidden="true" className="size-4 text-muted" />
                            <span className="[overflow-wrap:anywhere]">
                                <Trans
                                    t={t}
                                    i18nKey="repoLink.from"
                                    values={{
                                        place: `${repository ?? t('skills.unknownRepository')}/${source.path}`,
                                        commit: source.commit.slice(0, 7),
                                    }}
                                    components={{ code: <Code /> }}
                                />
                            </span>
                        </p>
                        <p className="text-small text-muted-foreground">{t('repoLink.readOnly')}</p>
                        {canEdit && (
                            <div className="flex flex-wrap gap-2">
                                <Button type="button" size="sm" onClick={() => setSyncing(true)}>
                                    <RefreshCw aria-hidden="true" className="size-3.5!" />
                                    {t('repoLink.sync')}
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    loading={update.isPending}
                                    loadingLabel={t('repoLink.unlinking')}
                                    onClick={() => void unlink()}
                                >
                                    <Unlink aria-hidden="true" className="size-3.5!" />
                                    {t('repoLink.unlink')}
                                </Button>
                            </div>
                        )}
                        {unlinkFailed && (
                            <Alert variant="err" role="alert">
                                <AlertDescription>{t('failed')}</AlertDescription>
                            </Alert>
                        )}
                    </div>
                )}
                {!canEdit && (
                    <Alert className="mb-4">
                        <AlertDescription>{t('readOnly')}</AlertDescription>
                    </Alert>
                )}
                {failure && (
                    <div ref={failureRef} tabIndex={-1} className="mb-4 outline-none">
                        <Alert variant="err" role="alert">
                            <AlertDescription className="flex flex-wrap items-center gap-3">
                                <span className="flex-1">{t(FAILURE_MESSAGE[failure])}</span>
                                {failure === 'conflict' && (
                                    <Button type="button" variant="secondary" onClick={onReload}>
                                        {t('skill.reload')}
                                    </Button>
                                )}
                            </AlertDescription>
                        </Alert>
                    </div>
                )}

                <EditorSection title={t('skill.about')} text={t('skill.aboutText')}>
                    <div className="grid items-start gap-4 sm:grid-cols-2">
                        <Field label={t('skill.name')} error={errors['name']}>
                            <Input
                                value={draft.name}
                                readOnly={readOnly}
                                autoComplete="off"
                                onChange={(event) => change('name', event.target.value)}
                            />
                        </Field>
                        <Field
                            label={t('skill.folderName')}
                            description={t('skill.folderNameHint')}
                            error={errors['folderName']}
                        >
                            <Input
                                value={draft.folderName}
                                readOnly={readOnly}
                                autoComplete="off"
                                spellCheck={false}
                                className="font-mono"
                                onChange={(event) => change('folderName', event.target.value)}
                            />
                        </Field>
                    </div>
                    <Field
                        label={t('skill.whenToUse')}
                        error={errors['description']}
                        labelAction={
                            <HelpMeWrite
                                workspaceId={workspaceId}
                                field="skillWhen"
                                fieldLabel={t('skill.whenToUse')}
                                disabled={readOnly}
                                getValue={() => draft.description}
                                getContext={() => [
                                    { label: 'Skill name', value: draft.name },
                                    { label: 'SKILL.md body', value: draft.body.slice(0, 4000) },
                                ]}
                                onApply={(text) => change('description', text)}
                            />
                        }
                    >
                        <textarea
                            rows={2}
                            value={draft.description}
                            readOnly={readOnly}
                            className={TEXTAREA}
                            onChange={(event) => change('description', event.target.value)}
                        />
                    </Field>
                </EditorSection>

                <EditorSection title={t('skill.whoCanUse')}>
                    <div
                        role="radiogroup"
                        aria-label={t('skill.whoCanUse')}
                        className="flex flex-col gap-2"
                    >
                        <label className="flex cursor-pointer items-start gap-2.5 has-disabled:cursor-default">
                            <input
                                type="radio"
                                name={invocationId}
                                checked={draft.invocation === SkillInvocation.enum.auto}
                                disabled={
                                    readOnly && draft.invocation !== SkillInvocation.enum.auto
                                }
                                onChange={() => change('invocation', SkillInvocation.enum.auto)}
                                className={NATIVE_CHOICE}
                            />
                            {t('skill.auto')}
                        </label>
                        <label className="flex cursor-pointer items-start gap-2.5 has-disabled:cursor-default">
                            <input
                                type="radio"
                                name={invocationId}
                                aria-describedby={explicitHintId}
                                checked={draft.invocation === SkillInvocation.enum.explicit}
                                disabled={
                                    readOnly && draft.invocation !== SkillInvocation.enum.explicit
                                }
                                onChange={() => change('invocation', SkillInvocation.enum.explicit)}
                                className={NATIVE_CHOICE}
                            />
                            <span className="flex flex-col">
                                {t('skill.explicit')}
                                <span
                                    id={explicitHintId}
                                    className="text-small text-muted-foreground"
                                >
                                    {t('skill.explicitText', { folder: draft.folderName })}
                                </span>
                            </span>
                        </label>
                    </div>
                </EditorSection>

                <EditorSection title={t('skill.instructions')} text={t('skill.instructionsText')}>
                    <div className="-mb-2 flex justify-end">
                        <HelpMeWrite
                            workspaceId={workspaceId}
                            field="skillBody"
                            fieldLabel={t('skill.instructions')}
                            disabled={readOnly}
                            getValue={() => draft.body}
                            getContext={() => [
                                { label: 'Skill name', value: draft.name },
                                { label: 'When to use it', value: draft.description },
                            ]}
                            onApply={(text) => change('body', text)}
                        />
                    </div>
                    <Field label={t('skill.instructions')} labelHidden error={errors['body']}>
                        <TranslatedMarkdownEditor
                            kind={readOnly ? 'skill-body-read' : 'skill-body'}
                            defaultMode={readOnly ? 'preview' : 'write'}
                            fieldLabel={t('skill.instructions')}
                            rows={16}
                            frontmatter
                            value={draft.body}
                            previewValue={skillMarkdownOf(draft)}
                            readOnly={readOnly}
                            onValueChange={(text) => change('body', text)}
                        />
                    </Field>
                </EditorSection>

                <EditorSection title={t('skill.files')} text={t('skill.filesText')}>
                    <SkillFilesField
                        folderName={draft.folderName}
                        body={draft.body}
                        files={draft.files}
                        onChange={(files) => change('files', files)}
                        readOnly={readOnly}
                        error={errors['files']}
                    />
                </EditorSection>
            </div>

            <aside aria-label={t('skill.usedBy')} className="flex min-w-0 flex-col gap-4">
                {canEdit && draft.invocation === SkillInvocation.enum.auto && (
                    <SkillPickPanel workspaceId={workspaceId} skill={draft} />
                )}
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
                        <p className="text-small text-muted-foreground">{t('skill.usedByEmpty')}</p>
                    )}
                </RailCard>
                <VersionsPanel
                    workspaceId={workspaceId}
                    kind="skill"
                    itemId={saved.id}
                    current={saved}
                    schema={Skill}
                    canRestore={canEdit && source === null}
                    dirty={JSON.stringify(draft) !== JSON.stringify(draftOf(saved))}
                    onRestored={(next) => {
                        setSaved(next);
                        setDraft(draftOf(next));
                    }}
                />
                <RailCard title={t('skill.sameFormat')}>
                    <p className="text-small text-text-2">
                        <Trans
                            t={t}
                            i18nKey="skill.sameFormatText"
                            components={{ code: <Code /> }}
                        />
                    </p>
                    {canEdit && (
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="self-start"
                            onClick={() => setExporting(true)}
                        >
                            <Upload aria-hidden="true" className="size-3.5!" />
                            {t('repoExport.open')}
                        </Button>
                    )}
                </RailCard>
            </aside>
            {canEdit && source !== null && (
                <SyncSkillDialog
                    workspaceId={workspaceId}
                    skill={saved}
                    source={source}
                    open={syncing}
                    onOpenChange={setSyncing}
                    onSynced={took}
                />
            )}
            {canEdit && (
                <SaveToRepoDialog
                    workspaceId={workspaceId}
                    skill={saved}
                    dirty={JSON.stringify(draft) !== JSON.stringify(draftOf(saved))}
                    open={exporting}
                    onOpenChange={setExporting}
                    onLinked={took}
                />
            )}
        </form>
    );
}
