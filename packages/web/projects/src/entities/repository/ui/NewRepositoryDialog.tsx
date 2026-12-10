import { useQuery } from '@tanstack/react-query';
import { DEFAULT_MAIN_BRANCH, type Repository, type WorkerSummary } from '@landed/contracts';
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
import { COMMON_NAMESPACE, LoadFailed, useAnnounce, useApiClient } from '@landed/web-shell';
import { useRef, useState, type FormEvent } from 'react';
import { Controller } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { repositoryQueries } from '../api/repository.queries';
import { PROJECTS_NAMESPACE } from '../../../shared/i18n/projects-messages';
import { noticeOf, type PickNotice } from '../../../shared/lib/pick-notice';
import {
    apiRepositoryError,
    locationFolderError,
    locationsError,
    repositoryFieldError,
    useRepositoryForm,
} from '../../../shared/lib/repository-form';
import type { PickFolderEnd } from '../../../shared/lib/usePickFolder';
import { ChooseFolderButton } from '../../../shared/ui/ChooseFolderButton';
import { PickNoticeLine } from '../../../shared/ui/PickNoticeLine';
import { WorkerSelect } from '../../../shared/ui/WorkerSelect';
import { useCreateRepository } from '../api/create-repository.mutation';
import { fillFromFolder } from '../../../shared/lib/fill-from-folder';
import type { PickedRepository } from '../../../shared/ui/LocationsField';
import { RepositoryKeyField } from '../../../shared/ui/RepositoryKeyField';

/** The dialog's sections: a padded body, then the footer on a line. */
const BODY = 'flex flex-col gap-4 px-5 py-[1.125rem]';
const FOOTER = 'border-t border-line px-5 py-3.5';

export interface NewRepositoryDialogProps {
    readonly workspaceId: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** Once it is created, e.g. to pick it or to open it. */
    readonly onCreated: (repository: Repository) => void;
}

/**
 * "New repository": a worker (an online one picked first) and the repository's folder on it,
 * typed or chosen in the worker's own folder dialog. The key (from the folder's name, shown as
 * small text with Edit), the name, the main branch and the remote follow the folder. More
 * workers' folders are added on the repository's page.
 */
export function NewRepositoryDialog({
    workspaceId,
    open,
    onOpenChange,
    onCreated,
}: NewRepositoryDialogProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                closeLabel={t('cancel')}
                className="max-h-[calc(100dvh-2rem)] max-w-[36rem] gap-0 overflow-y-auto p-0"
            >
                <DialogHeader className="gap-1.5 px-5 pt-5">
                    <DialogTitle className="text-h2">{t('newRepository.title')}</DialogTitle>
                    <DialogDescription className="text-text-2">
                        {t('newRepository.description')}
                    </DialogDescription>
                </DialogHeader>
                {/* Mounted only while open, so every opening starts afresh. */}
                {open && (
                    <NewRepositoryBody
                        workspaceId={workspaceId}
                        close={() => onOpenChange(false)}
                        onCreated={onCreated}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

function NewRepositoryBody({
    workspaceId,
    close,
    onCreated,
}: {
    readonly workspaceId: string;
    readonly close: () => void;
    readonly onCreated: (repository: Repository) => void;
}) {
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const workers = useQuery(workerQueries.list(api, workspaceId));
    const repositories = useQuery(repositoryQueries.list(api, workspaceId));
    if (workers.data) {
        const takenKeys = new Set((repositories.data?.repositories ?? []).map(({ key }) => key));
        return (
            <NewRepositoryForm
                workspaceId={workspaceId}
                workers={workers.data.workers}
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

function NewRepositoryForm({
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
    readonly onCreated: (repository: Repository) => void;
}) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const announce = useAnnounce();
    const create = useCreateRepository(workspaceId);
    const [failed, setFailed] = useState(false);
    const [notice, setNotice] = useState<PickNotice | null>(null);
    // Whether the person typed the key or the name: until then each follows the folder.
    const keyTyped = useRef(false);
    const nameTyped = useRef(false);
    const form = useRepositoryForm({
        key: '',
        name: '',
        mainBranch: DEFAULT_MAIN_BRANCH,
        remoteUrl: null,
        locations: [{ workerId: (workers.find(isOnline) ?? workers[0])?.id ?? '', folder: '' }],
    });
    const { errors } = form.formState;
    const workerId = form.watch('locations.0.workerId');
    const worker = workers.find(({ id }) => id === workerId);

    const follow = (picked: PickedRepository) =>
        fillFromFolder(form, picked, {
            keyFollows: !keyTyped.current,
            nameFollows: !nameTyped.current,
            isNew: true,
            takenKeys,
        });

    const fill = (picked: PickedRepository) => {
        form.setValue('locations.0.folder', picked.path, {
            shouldDirty: true,
            shouldValidate: form.formState.isSubmitted,
        });
        follow(picked);
        announce(t('chooseFolder.picked', { path: picked.path }));
    };

    const onPickEnd = (end: PickFolderEnd) => {
        const folder = end.kind === 'pick' ? end.pick.folder : null;
        if (folder !== null && (folder.gitRepo || folder.repoRoot === null)) {
            fill({ path: folder.path, mainBranch: folder.mainBranch, remoteUrl: folder.remoteUrl });
        }
        setNotice(noticeOf(end));
    };

    const createIfValid = form.handleSubmit(async (values) => {
        if (create.isPending) return;
        setFailed(false);
        try {
            const repository = await create.mutateAsync(values);
            announce(t('newRepository.created', { key: repository.key }), { snackbar: 'ok' });
            close();
            onCreated(repository);
        } catch (error) {
            const refusal = apiRepositoryError(error);
            if (refusal) {
                form.setError(refusal.field, { message: refusal.message }, { shouldFocus: true });
            } else {
                setFailed(true);
            }
        }
    });

    function submit(event: FormEvent<HTMLFormElement>): void {
        // The dialog may sit in another form (a project's settings): its submit stays here.
        event.stopPropagation();
        void createIfValid(event);
    }

    const workerName = worker?.name ?? '';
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
                {workers.length === 0 ? (
                    <p className="rounded-ctl border border-dashed border-line-3 px-4 py-3 text-small text-text-2">
                        {t('newRepository.noWorkers')}
                    </p>
                ) : (
                    <>
                        <Controller
                            control={form.control}
                            name="locations.0.workerId"
                            render={({ field }) => (
                                <Field
                                    label={t('newProject.worker')}
                                    error={locationsError(errors)}
                                >
                                    <WorkerSelect
                                        workers={workers}
                                        value={field.value ?? ''}
                                        onValueChange={(value) => {
                                            setNotice(null);
                                            field.onChange(value);
                                        }}
                                        onBlur={field.onBlur}
                                        ref={field.ref}
                                    />
                                </Field>
                            )}
                        />
                        <div className="flex flex-col gap-2">
                            <Field
                                label={t('repository.folder')}
                                error={locationFolderError(errors, 0)}
                                labelAction={
                                    <ChooseFolderButton
                                        workspaceId={workspaceId}
                                        worker={worker}
                                        repositoryLabel={t('newRepository.title')}
                                        onEnd={onPickEnd}
                                    />
                                }
                            >
                                <Input
                                    type="text"
                                    autoComplete="off"
                                    spellCheck={false}
                                    className="font-mono text-mono"
                                    placeholder={t('repositories.folderPlaceholder')}
                                    {...form.register('locations.0.folder', {
                                        onChange: (event: { target: { value: string } }) => {
                                            setNotice(null);
                                            setFailed(false);
                                            follow({
                                                path: event.target.value,
                                                mainBranch: null,
                                                remoteUrl: null,
                                            });
                                        },
                                    })}
                                />
                            </Field>
                            {notice !== null && (
                                <PickNoticeLine
                                    notice={notice}
                                    workerName={workerName}
                                    onUseRoot={(root, mainBranch) => {
                                        setNotice(null);
                                        fill({ path: root, mainBranch, remoteUrl: null });
                                    }}
                                />
                            )}
                        </div>
                    </>
                )}
                <RepositoryKeyField
                    form={form}
                    canEdit
                    onRenamed={() => {
                        keyTyped.current = true;
                    }}
                />
                <div className="grid items-start gap-3 min-[30rem]:grid-cols-2">
                    <Field
                        label={t('repositories.name')}
                        error={repositoryFieldError(errors, 'name')}
                    >
                        <Input
                            type="text"
                            autoComplete="off"
                            maxLength={60}
                            placeholder={t('repository.namePlaceholder')}
                            {...form.register('name', {
                                onChange: () => {
                                    nameTyped.current = true;
                                },
                            })}
                        />
                    </Field>
                    <Field
                        label={t('repositories.mainBranch')}
                        error={repositoryFieldError(errors, 'mainBranch')}
                    >
                        <Input
                            type="text"
                            autoComplete="off"
                            spellCheck={false}
                            className="font-mono text-mono"
                            {...form.register('mainBranch')}
                        />
                    </Field>
                </div>
            </div>
            <DialogFooter className={FOOTER}>
                <Button type="button" variant="secondary" onClick={close}>
                    {t('cancel')}
                </Button>
                <Button
                    type="submit"
                    loading={create.isPending}
                    loadingLabel=""
                    disabled={workers.length === 0}
                >
                    {t('newRepository.create')}
                </Button>
            </DialogFooter>
        </form>
    );
}
