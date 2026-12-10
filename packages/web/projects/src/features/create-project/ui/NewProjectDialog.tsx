import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { DEFAULT_MAIN_BRANCH, type Project, type WorkerSummary } from '@landed/contracts';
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
import { isOnline, workerQueries } from '@landed/web-workers';
import {
    COMMON_NAMESPACE,
    LoadFailed,
    useAnnounce,
    useApiClient,
    WorkspacePath,
} from '@landed/web-shell';
import { FolderSearch } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Controller } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { projectQueries } from '../../../entities/project';
import { PROJECTS_NAMESPACE } from '../../../shared/i18n/projects-messages';
import { apiFieldError, fieldErrorOf, useProjectForm } from '../../../shared/lib/project-form';
import { WorkerSelect } from '../../../shared/ui/WorkerSelect';
import { useCreateProject } from '../api/create-project.mutation';
import { folderName, suggestProjectKey } from '../model/suggest-key';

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
 * "New project": the worker (each with its status, an online one picked first), the folder on
 * it, then the name (the folder's name until it is typed), the key (suggested from the name
 * until it is typed) and the main branch (`main`). A note says that the folder is checked on
 * the worker when tickets run. Without workers it says so and leads to the Workers page.
 * A key another project has, or a worker deleted meanwhile, is marked on its field.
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
            <DialogContent closeLabel={t('cancel')} className="max-w-[36.25rem] gap-0 p-0">
                <DialogHeader className="gap-1.5 px-5 pt-5">
                    <DialogTitle className="text-h2">{t('newProject.title')}</DialogTitle>
                    <DialogDescription className="text-text-2">
                        {t('newProject.description')}
                    </DialogDescription>
                </DialogHeader>
                {/* Mounted only while open, so every opening starts afresh. */}
                {open && (
                    <NewProjectBody
                        workspaceId={workspaceId}
                        close={() => onOpenChange(false)}
                        onCreated={onCreated}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

function NewProjectBody({
    workspaceId,
    close,
    onCreated,
}: {
    readonly workspaceId: string;
    readonly close: () => void;
    readonly onCreated: (project: Project) => void;
}) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const workers = useQuery(workerQueries.list(api, workspaceId));
    const projects = useQuery(projectQueries.list(api, workspaceId));

    if (workers.data) {
        const list = workers.data.workers;
        if (list.length === 0) {
            return (
                <>
                    <div className={BODY}>
                        <p className="rounded-ctl border border-dashed border-line-3 px-4 py-3.5 text-text-2">
                            {t('newProject.noWorkers')}
                        </p>
                    </div>
                    <DialogFooter className={FOOTER}>
                        <Button type="button" variant="secondary" onClick={close}>
                            {t('cancel')}
                        </Button>
                        <Button asChild>
                            <Link to={WorkspacePath.Workers} onClick={close}>
                                {t('newProject.goToWorkers')}
                                <span aria-hidden="true" className="arr">
                                    →
                                </span>
                            </Link>
                        </Button>
                    </DialogFooter>
                </>
            );
        }
        const takenKeys = new Set((projects.data?.projects ?? []).map(({ key }) => key));
        return (
            <NewProjectForm
                workspaceId={workspaceId}
                workers={list}
                takenKeys={takenKeys}
                close={close}
                onCreated={onCreated}
            />
        );
    }
    if (workers.isError) {
        return (
            <div className={BODY}>
                <LoadFailed onRetry={() => void workers.refetch()} />
            </div>
        );
    }
    return (
        <div aria-busy="true" className={BODY}>
            <p className="sr-only">{tCommon('pending')}</p>
            <span aria-hidden="true" className="m-skel h-9 w-full rounded-ctl" />
            <span aria-hidden="true" className="m-skel h-9 w-full rounded-ctl" />
        </div>
    );
}

function NewProjectForm({
    workspaceId,
    workers,
    takenKeys,
    close,
    onCreated,
}: {
    readonly workspaceId: string;
    readonly workers: readonly WorkerSummary[];
    readonly takenKeys: ReadonlySet<string>;
    readonly close: () => void;
    readonly onCreated: (project: Project) => void;
}) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const announce = useAnnounce();
    const create = useCreateProject(workspaceId);
    const [failed, setFailed] = useState(false);
    // Whether the person typed the name or the key: until then each follows what it is from.
    const nameTyped = useRef(false);
    const keyTyped = useRef(false);
    const form = useProjectForm({
        name: '',
        key: '',
        workerId: (workers.find(isOnline) ?? workers[0])?.id ?? '',
        folder: '',
        mainBranch: DEFAULT_MAIN_BRANCH,
        description: '',
    });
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
                <Controller
                    control={form.control}
                    name="workerId"
                    render={({ field }) => (
                        <Field
                            label={t('newProject.worker')}
                            error={fieldErrorOf(errors, 'workerId')}
                        >
                            <WorkerSelect
                                workers={workers}
                                value={field.value}
                                onValueChange={field.onChange}
                                onBlur={field.onBlur}
                                ref={field.ref}
                            />
                        </Field>
                    )}
                />
                <Field
                    label={t('newProject.folder')}
                    description={t('newProject.folderHint')}
                    error={fieldErrorOf(errors, 'folder')}
                >
                    <Input
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        className="font-mono text-mono"
                        placeholder={t('newProject.folderPlaceholder')}
                        {...form.register('folder', {
                            onChange: (event: { target: { value: string } }) => {
                                setFailed(false);
                                if (nameTyped.current) return;
                                const name = folderName(event.target.value);
                                form.setValue('name', name);
                                followName(name);
                            },
                        })}
                    />
                </Field>
                <Field label={t('newProject.name')} error={fieldErrorOf(errors, 'name')}>
                    <Input
                        type="text"
                        autoComplete="off"
                        {...form.register('name', {
                            onChange: (event: { target: { value: string } }) => {
                                setFailed(false);
                                nameTyped.current = true;
                                followName(event.target.value);
                            },
                        })}
                    />
                </Field>
                <div className="grid items-start gap-4 min-[30rem]:grid-cols-2">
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
                            className="font-mono text-mono uppercase"
                            {...form.register('key', {
                                setValueAs: (value: string) => value.toUpperCase(),
                                onChange: () => {
                                    setFailed(false);
                                    keyTyped.current = true;
                                },
                            })}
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
                            className="font-mono text-mono"
                            {...form.register('mainBranch', { onChange: () => setFailed(false) })}
                        />
                    </Field>
                </div>
                <p className="flex gap-2.5 rounded-ctl bg-muted-bg px-3.5 py-3 text-small text-text-2">
                    <FolderSearch
                        aria-hidden="true"
                        className="mt-px size-4 flex-none text-link"
                        strokeWidth={2}
                    />
                    {t('newProject.checkLater')}
                </p>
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
