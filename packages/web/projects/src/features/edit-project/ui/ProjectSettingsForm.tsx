import type { Project, WorkerSummary } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Button,
    Field,
    Input,
    SettingsSection,
    SettingsSectionBody,
    SettingsSectionFooter,
} from '@landed/design-system';
import { ApiError, useAnnounce } from '@landed/web-shell';
import { useState, type FormEvent } from 'react';
import { Controller } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { PROJECTS_NAMESPACE } from '../../../shared/i18n/projects-messages';
import { apiFieldError, fieldErrorOf, useProjectForm } from '../../../shared/lib/project-form';
import { WorkerSelect } from '../../../shared/ui/WorkerSelect';
import { useUpdateProject } from '../api/update-project.mutation';

const CONFLICT = 409;
const GENERIC_CONFLICT = 'Conflict';

/** What went wrong with the last save, beyond a marked field. */
const SaveProblem = { None: 'none', Conflict: 'conflict', Failed: 'failed' } as const;
type SaveProblem = (typeof SaveProblem)[keyof typeof SaveProblem];

export interface ProjectSettingsFormProps {
    readonly workspaceId: string;
    readonly project: Project;
    /** The workspace's workers, to pick the project's from. */
    readonly workers: readonly WorkerSummary[];
    /** Whether the person may change it; a Member sees the settings read-only. */
    readonly canEdit: boolean;
    /** Loads the project as stored now, after someone else saved it. */
    readonly onReload: () => void;
}

/**
 * The project's settings in two sections, "General" (name, key, description) and
 * "Repository" (worker, folder, main branch), saved together as the next version. A save after
 * someone else's asks to reload; a key another project has, or a deleted worker, is marked
 * on its field.
 */
export function ProjectSettingsForm({
    workspaceId,
    project,
    workers,
    canEdit,
    onReload,
}: ProjectSettingsFormProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const announce = useAnnounce();
    const update = useUpdateProject(workspaceId, project.id);
    const [problem, setProblem] = useState<SaveProblem>(SaveProblem.None);
    const form = useProjectForm({
        name: project.name,
        key: project.key,
        workerId: project.workerId ?? '',
        folder: project.folder,
        mainBranch: project.mainBranch,
        description: project.description,
    });
    const { errors } = form.formState;
    const clear = () => setProblem(SaveProblem.None);

    const saveIfValid = form.handleSubmit(
        async (values) => {
            if (update.isPending) return;
            clear();
            try {
                const saved = await update.mutateAsync({ ...values, version: project.version });
                form.reset({ ...values, workerId: saved.workerId ?? '' });
                announce(t('settings.saved'), { snackbar: 'ok' });
            } catch (error) {
                const refusal = apiFieldError(error);
                if (refusal) {
                    form.setError(
                        refusal.field,
                        { message: refusal.message },
                        { shouldFocus: true },
                    );
                } else if (
                    error instanceof ApiError &&
                    error.status === CONFLICT &&
                    error.code === GENERIC_CONFLICT
                ) {
                    setProblem(SaveProblem.Conflict);
                } else {
                    setProblem(SaveProblem.Failed);
                }
            }
        },
        () => announce(t('settings.invalid')),
    );

    function submit(event: FormEvent<HTMLFormElement>): void {
        void saveIfValid(event);
    }

    return (
        <form noValidate onSubmit={submit} className="flex flex-col gap-5">
            {problem === SaveProblem.Conflict && (
                <Alert variant="warn">
                    <AlertDescription className="flex flex-wrap items-center gap-3">
                        <span className="min-w-0 flex-1">{t('settings.conflict')}</span>
                        <Button type="button" variant="secondary" size="sm" onClick={onReload}>
                            {t('settings.reload')}
                        </Button>
                    </AlertDescription>
                </Alert>
            )}
            {problem === SaveProblem.Failed && (
                <Alert variant="err" className="border-err-line">
                    <AlertDescription className="text-err-text">{t('failed')}</AlertDescription>
                </Alert>
            )}
            <fieldset disabled={!canEdit} className="contents">
                <SettingsSection
                    title={t('settings.general')}
                    description={t('settings.generalText')}
                >
                    <SettingsSectionBody>
                        <Field label={t('newProject.name')} error={fieldErrorOf(errors, 'name')}>
                            <Input
                                type="text"
                                autoComplete="off"
                                {...form.register('name', { onChange: clear })}
                            />
                        </Field>
                        <Field
                            label={t('newProject.key')}
                            description={t('newProject.keyHint', { key: form.watch('key') })}
                            error={fieldErrorOf(errors, 'key')}
                        >
                            <Input
                                type="text"
                                autoComplete="off"
                                spellCheck={false}
                                maxLength={6}
                                className="max-w-40 font-mono text-mono uppercase"
                                {...form.register('key', {
                                    setValueAs: (value: string) => value.toUpperCase(),
                                    onChange: clear,
                                })}
                            />
                        </Field>
                        <Field
                            label={t('settings.description')}
                            description={t('settings.descriptionHint')}
                            error={fieldErrorOf(errors, 'description')}
                        >
                            <Input
                                type="text"
                                autoComplete="off"
                                {...form.register('description', { onChange: clear })}
                            />
                        </Field>
                    </SettingsSectionBody>
                </SettingsSection>
                <SettingsSection
                    title={t('settings.repository')}
                    description={t('settings.repositoryText')}
                >
                    <SettingsSectionBody>
                        <Controller
                            control={form.control}
                            name="workerId"
                            render={({ field }) => (
                                <Field
                                    label={t('newProject.worker')}
                                    description={
                                        project.workerId === null && field.value === ''
                                            ? t('project.needsWorker')
                                            : undefined
                                    }
                                    error={fieldErrorOf(errors, 'workerId')}
                                >
                                    <WorkerSelect
                                        workers={workers}
                                        value={field.value}
                                        onValueChange={(value) => {
                                            clear();
                                            field.onChange(value);
                                        }}
                                        onBlur={field.onBlur}
                                        ref={field.ref}
                                        disabled={!canEdit}
                                    />
                                </Field>
                            )}
                        />
                        <Field
                            label={t('newProject.folder')}
                            description={t('newProject.checkLater')}
                            error={fieldErrorOf(errors, 'folder')}
                        >
                            <Input
                                type="text"
                                autoComplete="off"
                                spellCheck={false}
                                className="font-mono text-mono"
                                {...form.register('folder', { onChange: clear })}
                            />
                        </Field>
                        <Field
                            label={t('newProject.mainBranch')}
                            description={t('newProject.mainBranchHint')}
                            error={fieldErrorOf(errors, 'mainBranch')}
                        >
                            <Input
                                type="text"
                                autoComplete="off"
                                spellCheck={false}
                                className="max-w-80 font-mono text-mono"
                                {...form.register('mainBranch', { onChange: clear })}
                            />
                        </Field>
                    </SettingsSectionBody>
                    {canEdit && (
                        <SettingsSectionFooter>
                            <Button
                                type="submit"
                                loading={update.isPending}
                                disabled={!form.formState.isDirty}
                            >
                                {t('settings.save')}
                            </Button>
                        </SettingsSectionFooter>
                    )}
                </SettingsSection>
            </fieldset>
        </form>
    );
}
