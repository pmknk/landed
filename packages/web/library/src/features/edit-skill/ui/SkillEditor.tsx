import { Link } from '@tanstack/react-router';
import {
    LibraryErrorCode,
    SkillInvocation,
    UpdateSkillInput,
    type Agent,
    type SkillSettings,
    Skill,
    skillMarkdownOf,
    testEnvironmentOf,
    NEW_TEST_ENVIRONMENT_FRONT_MATTER,
} from '@landed/contracts';
import { Alert, AlertDescription, Badge, Button, Field, Input } from '@landed/design-system';
import { ApiError, TranslatedMarkdownEditor, useAnnounce } from '@landed/web-shell';
import { Bot, Upload } from 'lucide-react';
import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { SkillIcon } from '../../../entities/skill';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { fieldErrorsOf, fieldMessage, type FieldErrors } from '../../../shared/lib/issue';
import { Code } from '../../../shared/ui/Code';
import { EditorSection } from '../../../shared/ui/EditorSection';
import { RailCard } from '../../../shared/ui/RailCard';
import { TestEnvironmentCard } from '../../../entities/test';
import { VersionsPanel } from '../../../shared/ui/VersionsPanel';
import { NATIVE_CHOICE, TEXTAREA } from '../../../shared/ui/text-styles';
import { SkillPickPanel } from '../../../entities/test-run';
import { useUpdateSkill } from '../api/update-skill.mutation';
import { SkillFilesField } from './SkillFilesField';
import { HelpMeWrite } from '../../../entities/write-help';
import { SaveToRepoDialog } from './SaveToRepoDialog';
import { missingSkillLinks } from '../../../shared/lib/skill-links';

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
        extraFrontmatter: skill.extraFrontmatter,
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
    const readOnly = !canEdit;
    const [exporting, setExporting] = useState(false);
    const usedBy = agents.filter((agent) =>
        agent.skills.some((ref) => ref.kind === 'landed' && ref.skillId === skill.id),
    );
    const environment = useMemo(
        () => testEnvironmentOf(skillMarkdownOf(draft), draft.folderName),
        [draft],
    );
    const missingLinks = useMemo(
        () =>
            missingSkillLinks(
                draft.body,
                draft.files.map(({ path }) => path),
            ),
        [draft.body, draft.files],
    );

    function change<K extends keyof SkillSettings>(key: K, value: SkillSettings[K]): void {
        setDraft((current) => ({ ...current, [key]: value }));
        if (errors[key] !== undefined) setErrors((current) => ({ ...current, [key]: undefined }));
    }

    function fail(reason: Failure): void {
        setFailure(reason);
        requestAnimationFrame(() => failureRef.current?.focus());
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
                        {t('skill.eyebrow')}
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
                    <Button type="button" variant="secondary" onClick={onCancel}>
                        {t('skill.cancel')}
                    </Button>
                    {canEdit && (
                        <Button
                            type="submit"
                            loading={update.isPending}
                            loadingLabel={t('skill.saving')}
                        >
                            {t('skill.save')}
                        </Button>
                    )}
                    {headerActions}
                </div>
            </header>

            <div className="flex min-w-0 flex-col">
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
                    <Field
                        label={t('skill.instructions')}
                        labelHidden
                        error={errors['body']}
                        labelAction={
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
                        }
                    >
                        <TranslatedMarkdownEditor
                            editor="code"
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
                    {missingLinks.length > 0 && (
                        <Alert variant="warn">
                            <AlertDescription className="flex flex-col gap-1.5">
                                <span className="font-medium">
                                    {t('skill.missingLinks', { count: missingLinks.length })}
                                </span>
                                <ul className="list-disc ps-5">
                                    {missingLinks.map((link) => (
                                        <li key={link}>
                                            <Code>{link}</Code>
                                        </li>
                                    ))}
                                </ul>
                            </AlertDescription>
                        </Alert>
                    )}
                </EditorSection>

                <EditorSection
                    title={t('tests.env.frontmatter')}
                    text={t('tests.env.frontmatterHint')}
                >
                    <Field label={t('tests.env.frontmatter')} labelHidden>
                        <textarea
                            className={`${TEXTAREA} font-mono text-mono-sm`}
                            rows={Math.min(
                                10,
                                Math.max(3, draft.extraFrontmatter.split('\n').length + 1),
                            )}
                            spellCheck={false}
                            readOnly={readOnly}
                            placeholder={NEW_TEST_ENVIRONMENT_FRONT_MATTER}
                            value={draft.extraFrontmatter}
                            onChange={(event) => change('extraFrontmatter', event.target.value)}
                        />
                    </Field>
                </EditorSection>

                <EditorSection title={t('skill.files')} text={t('skill.filesText')}>
                    <SkillFilesField
                        workspaceId={workspaceId}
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
                {environment !== null && <TestEnvironmentCard environment={environment} />}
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
                    canRestore={canEdit}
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
            {canEdit && (
                <SaveToRepoDialog
                    workspaceId={workspaceId}
                    skill={saved}
                    dirty={JSON.stringify(draft) !== JSON.stringify(draftOf(saved))}
                    open={exporting}
                    onOpenChange={setExporting}
                />
            )}
        </form>
    );
}
