import { useQuery } from '@tanstack/react-query';
import type { Project } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Button,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Field,
    Input,
} from '@landed/design-system';
import { useAnnounce, useApiClient } from '@landed/web-shell';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Controller } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { projectQueries } from '../../../entities/project';
import { RepositoryPicker } from '../../../entities/repository';
import { PROJECTS_NAMESPACE } from '../../../shared/i18n/projects-messages';
import { apiFieldError, fieldErrorOf, useProjectForm } from '../../../shared/lib/project-form';
import { useCreateProject } from '../api/create-project.mutation';
import { suggestProjectKey } from '../model/suggest-key';

/** The dialog's sections: a padded body, then the footer on a line. */
const BODY = 'flex flex-col gap-4 px-5 py-[1.125rem]';
const FOOTER = 'border-t border-line px-5 py-3.5';

export interface NewProjectDialogProps {
    readonly workspaceId: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** Once it is created, e.g. to open it. */
    readonly onCreated: (project: Project) => void;
}

/**
 * "New project": its name, its ticket prefix (suggested from the name until it is typed) and,
 * optionally, its default repositories, picked from the workspace's or made here with "New
 * repository" (the first one is primary). A project without repositories runs work without
 * code. A prefix another project has, or a repository deleted meanwhile, is marked on its field.
 */
export function NewProjectDialog({
    workspaceId,
    open,
    onOpenChange,
    onCreated,
}: NewProjectDialogProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                closeLabel={t('cancel')}
                className="max-h-[calc(100dvh-2rem)] max-w-[40rem] gap-0 overflow-y-auto p-0"
            >
                <DialogHeader className="gap-1.5 px-5 pt-5">
                    <DialogTitle className="text-h2">{t('newProject.title')}</DialogTitle>
                    <DialogDescription className="text-text-2">
                        {t('newProject.description')}
                    </DialogDescription>
                </DialogHeader>
                {/* Mounted only while open, so every opening starts afresh. */}
                {open && (
                    <NewProjectForm
                        workspaceId={workspaceId}
                        close={() => onOpenChange(false)}
                        onCreated={onCreated}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

function NewProjectForm({
    workspaceId,
    close,
    onCreated,
}: {
    readonly workspaceId: string;
    readonly close: () => void;
    readonly onCreated: (project: Project) => void;
}) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const announce = useAnnounce();
    const api = useApiClient();
    const projects = useQuery(projectQueries.list(api, workspaceId));
    const takenKeys = new Set((projects.data?.projects ?? []).map(({ key }) => key));
    const create = useCreateProject(workspaceId);
    const [failed, setFailed] = useState(false);
    const hintId = useId();
    // Whether the person typed the key: until then it follows the name.
    const keyTyped = useRef(false);
    const form = useProjectForm({ name: '', key: '', repositoryIds: [], description: '' });
    const { errors } = form.formState;
    const key = form.watch('key');

    function followName(name: string): void {
        if (keyTyped.current) return;
        form.setValue('key', suggestProjectKey(name, takenKeys));
    }

    const createIfValid = form.handleSubmit(async (values) => {
        if (create.isPending) return;
        setFailed(false);
        try {
            const project = await create.mutateAsync(values);
            announce(t('newProject.created', { name: project.name }), { snackbar: 'ok' });
            close();
            onCreated(project);
        } catch (error) {
            const refusal = apiFieldError(error);
            if (refusal) {
                form.setError(refusal.field, { message: refusal.message }, { shouldFocus: true });
            } else {
                setFailed(true);
            }
        }
    });

    function submit(event: FormEvent<HTMLFormElement>): void {
        void createIfValid(event);
    }

    return (
        <form noValidate onSubmit={submit}>
            <div className={BODY}>
                {failed && (
                    <Alert variant="err" className="border-err-line [&>svg]:size-4">
                        <AlertDescription className="text-body text-err-text">
                            {t('failed')}
                        </AlertDescription>
                    </Alert>
                )}
                <Field label={t('newProject.name')} error={fieldErrorOf(errors, 'name')}>
                    <Input
                        type="text"
                        autoComplete="off"
                        {...form.register('name', {
                            onChange: (event: { target: { value: string } }) => {
                                setFailed(false);
                                followName(event.target.value);
                            },
                        })}
                    />
                </Field>
                <Field
                    label={t('newProject.key')}
                    description={
                        key ? t('newProject.keyHint', { key }) : t('newProject.keyHintEmpty')
                    }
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
                            onChange: () => {
                                setFailed(false);
                                keyTyped.current = true;
                            },
                        })}
                    />
                </Field>
                <fieldset className="flex min-w-0 flex-col gap-2">
                    <legend className="mb-1.5 text-label text-foreground">
                        {t('newProject.repositories')}
                    </legend>
                    <p id={hintId} className="text-small text-muted-foreground">
                        {t('newProject.repositoriesHint')}
                    </p>
                    <Controller
                        control={form.control}
                        name="repositoryIds"
                        render={({ field }) => (
                            <RepositoryPicker
                                workspaceId={workspaceId}
                                value={field.value ?? []}
                                onChange={(ids) => {
                                    setFailed(false);
                                    field.onChange(ids);
                                }}
                                canEdit
                                describedBy={hintId}
                            />
                        )}
                    />
                    {fieldErrorOf(errors, 'repositoryIds') && (
                        <p role="alert" className="text-small text-err-text">
                            {fieldErrorOf(errors, 'repositoryIds')}
                        </p>
                    )}
                </fieldset>
            </div>
            <DialogFooter className={FOOTER}>
                <Button type="button" variant="secondary" onClick={close}>
                    {t('cancel')}
                </Button>
                <Button type="submit" loading={create.isPending} loadingLabel="">
                    {t('newProject.create')}
                </Button>
            </DialogFooter>
        </form>
    );
}
