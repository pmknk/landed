import { MAX_REPOSITORY_LOCATIONS, type WorkerSummary } from '@landed/contracts';
import { Button, Field, Input } from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useFieldArray } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { PROJECTS_NAMESPACE } from '../i18n/projects-messages';
import { noticeOf, type PickNotice } from '../lib/pick-notice';
import { locationFolderError, locationsError, type RepositoryForm } from '../lib/repository-form';
import type { PickFolderEnd } from '../lib/usePickFolder';
import { ChooseFolderButton } from './ChooseFolderButton';
import { PickNoticeLine } from './PickNoticeLine';
import { WorkerDot } from './WorkerDot';
import { WorkerSelect } from './WorkerSelect';

/** What a folder chosen in a worker's dialog says about the repository. */
export interface PickedRepository {
    readonly path: string;
    readonly mainBranch: string | null;
    readonly remoteUrl: string | null;
}

export interface LocationsFieldProps {
    readonly form: RepositoryForm;
    readonly workspaceId: string;
    readonly workers: readonly WorkerSummary[];
    readonly canEdit: boolean;
    /** Told of every change, e.g. to clear a failed save's message. */
    readonly onChange: () => void;
    /** Told of each folder chosen in a dialog or typed, e.g. to fill the name and the key. */
    readonly onFolder: (picked: PickedRepository) => void;
}

/**
 * Where the repository is cloned: one row per worker, with the worker's status, its folder
 * there (typed, or chosen in the worker's own folder dialog) and Remove; then "Add location"
 * with a pick of the workers it has no folder on yet. At most one folder per worker.
 */
export function LocationsField({
    form,
    workspaceId,
    workers,
    canEdit,
    onChange,
    onFolder,
}: LocationsFieldProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const locations = useFieldArray({ control: form.control, name: 'locations' });
    const values = form.watch('locations') ?? [];
    const [adding, setAdding] = useState('');
    const free = workers.filter(({ id }) => !values.some(({ workerId }) => workerId === id));
    const listError = locationsError(form.formState.errors);

    return (
        <div className="flex flex-col gap-3">
            {locations.fields.length === 0 ? (
                <p className="rounded-ctl border border-dashed border-line-3 px-4 py-3 text-small text-text-2">
                    {t('repository.noLocations')}
                </p>
            ) : (
                <ul aria-label={t('repository.locations')} className="flex flex-col gap-3">
                    {locations.fields.map((field, index) => (
                        <LocationRow
                            key={field.id}
                            form={form}
                            index={index}
                            workspaceId={workspaceId}
                            worker={workers.find(({ id }) => id === values[index]?.workerId)}
                            canEdit={canEdit}
                            onChange={onChange}
                            onFolder={onFolder}
                            onRemove={() => {
                                onChange();
                                locations.remove(index);
                            }}
                        />
                    ))}
                </ul>
            )}
            {listError && (
                <p role="alert" className="text-small text-err-text">
                    {listError}
                </p>
            )}
            {canEdit && free.length > 0 && locations.fields.length < MAX_REPOSITORY_LOCATIONS && (
                <div className="flex flex-wrap items-end gap-2">
                    <Field label={t('repository.addLocationWorker')} className="min-w-56">
                        <WorkerSelect workers={free} value={adding} onValueChange={setAdding} />
                    </Field>
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="mb-0.5"
                        disabled={adding === ''}
                        onClick={() => {
                            onChange();
                            locations.append({ workerId: adding, folder: '' });
                            setAdding('');
                        }}
                    >
                        <Plus aria-hidden="true" />
                        {t('repository.addLocation')}
                    </Button>
                </div>
            )}
        </div>
    );
}

/** One worker's folder of the repository. */
function LocationRow({
    form,
    index,
    workspaceId,
    worker,
    canEdit,
    onChange,
    onFolder,
    onRemove,
}: {
    readonly form: RepositoryForm;
    readonly index: number;
    readonly workspaceId: string;
    readonly worker: WorkerSummary | undefined;
    readonly canEdit: boolean;
    readonly onChange: () => void;
    readonly onFolder: (picked: PickedRepository) => void;
    readonly onRemove: () => void;
}) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const announce = useAnnounce();
    const [notice, setNotice] = useState<PickNotice | null>(null);
    const workerName = worker?.name ?? t('repository.deletedWorker');
    const error = locationFolderError(form.formState.errors, index);

    const fill = (picked: PickedRepository) => {
        form.setValue(`locations.${index}.folder`, picked.path, {
            shouldDirty: true,
            shouldValidate: form.formState.isSubmitted,
        });
        onChange();
        onFolder(picked);
        announce(t('chooseFolder.picked', { path: picked.path }));
    };

    const onPickEnd = (end: PickFolderEnd) => {
        const folder = end.kind === 'pick' ? end.pick.folder : null;
        if (folder !== null && (folder.gitRepo || folder.repoRoot === null)) {
            fill({ path: folder.path, mainBranch: folder.mainBranch, remoteUrl: folder.remoteUrl });
        }
        setNotice(noticeOf(end));
    };

    return (
        <li
            aria-label={workerName}
            className="flex flex-col gap-2 rounded-ctl border border-line bg-background p-3.5"
        >
            <div className="flex items-center gap-2">
                {worker !== undefined && <WorkerDot status={worker.status} />}
                <span className="min-w-0 flex-1 truncate text-label text-foreground">
                    {workerName}
                </span>
                {worker !== undefined && (
                    <span className="text-small text-muted-foreground">
                        {t(`workerStatus.${worker.status}`)}
                    </span>
                )}
                {canEdit && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="size-8 p-0 text-muted-foreground"
                        aria-label={t('repository.removeLocation', { worker: workerName })}
                        onClick={onRemove}
                    >
                        <X aria-hidden="true" />
                    </Button>
                )}
            </div>
            <Field
                label={t('repository.folder')}
                error={error}
                labelAction={
                    canEdit ? (
                        <ChooseFolderButton
                            workspaceId={workspaceId}
                            worker={worker}
                            repositoryLabel={workerName}
                            onEnd={onPickEnd}
                        />
                    ) : undefined
                }
            >
                <Input
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    className="font-mono text-mono"
                    placeholder={t('repositories.folderPlaceholder')}
                    {...form.register(`locations.${index}.folder`, {
                        onChange: (event: { target: { value: string } }) => {
                            setNotice(null);
                            onChange();
                            onFolder({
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
        </li>
    );
}
