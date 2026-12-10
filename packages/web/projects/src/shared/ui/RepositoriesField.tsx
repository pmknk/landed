import {
    DEFAULT_MAIN_BRANCH,
    MAX_PROJECT_REPOSITORIES,
    MAX_REPOSITORY_KEY_LENGTH,
    repositoryKeyFromFolder,
    type ProjectSettings,
    type RepositoryUse,
    type WorkerSummary,
} from '@landed/contracts';
import { Button, Field, Input } from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { ChevronRight, CircleAlert, Plus, Workflow, X } from 'lucide-react';
import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { useFieldArray, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { PROJECTS_NAMESPACE } from '../i18n/projects-messages';
import { folderName } from '../lib/folder-name';
import {
    repositoriesErrorOf,
    repositoryErrorOf,
    type ProjectFormValues,
} from '../lib/project-form';
import type { PickFolderEnd } from '../lib/usePickFolder';
import { ChooseFolderButton } from './ChooseFolderButton';

type ProjectForm = UseFormReturn<ProjectFormValues, unknown, ProjectSettings>;

export interface RepositoriesFieldProps {
    readonly form: ProjectForm;
    /** Whether the person may change them; read-only otherwise. */
    readonly canEdit: boolean;
    /** Told of every change, e.g. to clear a failed save's message. */
    readonly onChange: () => void;
    /** Told when the primary repository's folder changes, e.g. to suggest the project's name. */
    readonly onPrimaryFolder?: (folder: string) => void;
    /**
     * The blocks of the pipeline that name a repository, by key (as saved): such a repository
     * cannot be removed, and the blocks are listed with it.
     */
    readonly uses?: readonly RepositoryUse[];
    /** For "Choose folder": the workspace, and the worker whose folder dialog opens. */
    readonly workspaceId: string;
    readonly worker: WorkerSummary | undefined;
}

/** A key from the folder that no other repository of the list has: `api`, then `api-2`… */
function freeKey(folder: string, taken: ReadonlySet<string>): string {
    const base = repositoryKeyFromFolder(folder);
    if (!taken.has(base)) return base;
    for (let count = 2; ; count += 1) {
        const key = `${base}-${count}`;
        if (!taken.has(key)) return key;
    }
}

/** What a folder dialog left to say under a repository's folder. */
type PickNotice =
    | { readonly kind: 'notGit' }
    | { readonly kind: 'repoRoot'; readonly root: string; readonly mainBranch: string | null }
    | { readonly kind: 'noDisplay' | 'timedOut' | 'offline' }
    | { readonly kind: 'failed'; readonly error: string | null };

/** What a dialog's end leaves to say; null when there is nothing (picked a repository, or cancelled). */
function noticeOf(end: PickFolderEnd): PickNotice | null {
    if (end.kind !== 'pick') return end;
    const { outcome, folder } = end.pick;
    if (outcome === 'cancelled') return null;
    if (outcome !== 'picked') return { kind: outcome };
    if (folder === null) return { kind: 'failed', error: null };
    if (folder.gitRepo) return null;
    if (folder.repoRoot !== null) {
        return { kind: 'repoRoot', root: folder.repoRoot, mainBranch: folder.mainBranch };
    }
    return { kind: 'notGit' };
}

/**
 * A project's repositories, one card each: its folder on the worker (typed, or chosen in the
 * worker's own folder dialog), an optional name, its main branch, and whether it is the
 * primary one (a radio across the cards). Its key comes from the folder's name and is shown
 * as small text under its title, with "Edit" to rename it. A repository the pipeline uses
 * cannot be removed: the blocks that use it are listed instead.
 */
export function RepositoriesField({
    form,
    canEdit,
    onChange,
    onPrimaryFolder,
    uses = [],
    workspaceId,
    worker,
}: RepositoriesFieldProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const radioName = useId();
    const repositories = useFieldArray({ control: form.control, name: 'repositories' });
    const values = form.watch('repositories');
    const { errors } = form.formState;
    // The cards whose key no longer follows the folder: renamed by the person, or saved before.
    const [keyFixed] = useState(
        () =>
            new Set(
                repositories.fields
                    .filter((_, at) => (values[at]?.key ?? '') !== '')
                    .map(({ id }) => id),
            ),
    );
    const listError = repositoriesErrorOf(errors);

    const setPrimary = (index: number) => {
        onChange();
        values.forEach((_, at) =>
            form.setValue(`repositories.${at}.primary`, at === index, { shouldDirty: true }),
        );
    };

    const followFolder = (index: number, id: string, folder: string) => {
        onChange();
        if (values[index]?.primary) onPrimaryFolder?.(folder);
        if (keyFixed.has(id)) return;
        const taken = new Set(values.filter((_, at) => at !== index).map(({ key }) => key));
        form.setValue(`repositories.${index}.key`, freeKey(folder, taken), { shouldDirty: true });
    };

    return (
        <div className="flex flex-col gap-3">
            <ul aria-label={t('repositories.listLabel')} className="flex flex-col gap-3">
                {repositories.fields.map((field, index) => {
                    const value = values[index];
                    const key = value?.key ?? '';
                    const usedBy = uses.filter(({ repositoryKey }) => repositoryKey === key);
                    const nodes = [...new Set(usedBy.map(({ nodeTitle }) => nodeTitle))].join(', ');
                    return (
                        <RepositoryCard
                            key={field.id}
                            form={form}
                            index={index}
                            canEdit={canEdit}
                            radioName={radioName}
                            nodes={usedBy.length > 0 ? nodes : null}
                            removable={repositories.fields.length > 1}
                            workspaceId={workspaceId}
                            worker={worker}
                            onChange={onChange}
                            onFolder={(folder) => followFolder(index, field.id, folder)}
                            onKeyRenamed={() => keyFixed.add(field.id)}
                            onPrimary={() => setPrimary(index)}
                            onRemove={() => {
                                onChange();
                                const wasPrimary = value?.primary === true;
                                keyFixed.delete(field.id);
                                repositories.remove(index);
                                if (wasPrimary) {
                                    form.setValue('repositories.0.primary', true, {
                                        shouldDirty: true,
                                    });
                                }
                            }}
                        />
                    );
                })}
            </ul>
            <p id={`${radioName}-primary-hint`} className="text-small text-muted-foreground">
                {t('repositories.primaryHint')}
            </p>
            {listError && (
                <p role="alert" className="text-small text-err-text">
                    {listError}
                </p>
            )}
            {canEdit &&
                (repositories.fields.length < MAX_PROJECT_REPOSITORIES ? (
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="self-start"
                        onClick={() => {
                            onChange();
                            repositories.append({
                                key: '',
                                name: '',
                                folder: '',
                                mainBranch: DEFAULT_MAIN_BRANCH,
                                primary: repositories.fields.length === 0,
                            });
                        }}
                    >
                        <Plus aria-hidden="true" />
                        {t('repositories.add')}
                    </Button>
                ) : (
                    <p className="text-small text-muted-foreground">{t('repositories.max')}</p>
                ))}
        </div>
    );
}

interface RepositoryCardProps {
    readonly form: ProjectForm;
    readonly index: number;
    readonly canEdit: boolean;
    readonly radioName: string;
    /** The pipeline's blocks that use it, by title; null when none do. */
    readonly nodes: string | null;
    readonly removable: boolean;
    readonly workspaceId: string;
    readonly worker: WorkerSummary | undefined;
    readonly onChange: () => void;
    readonly onFolder: (folder: string) => void;
    readonly onKeyRenamed: () => void;
    readonly onPrimary: () => void;
    readonly onRemove: () => void;
}

/** One repository: its title and key, its folder (with "Choose folder"), name and branch. */
function RepositoryCard({
    form,
    index,
    canEdit,
    radioName,
    nodes,
    removable,
    workspaceId,
    worker,
    onChange,
    onFolder,
    onKeyRenamed,
    onPrimary,
    onRemove,
}: RepositoryCardProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const announce = useAnnounce();
    const [notice, setNotice] = useState<PickNotice | null>(null);
    const value = form.watch(`repositories.${index}`);
    const { errors } = form.formState;
    const title =
        value.name.trim() ||
        folderName(value.folder) ||
        t('repositories.repository', { index: index + 1 });
    const workerName = worker?.name ?? '';
    const detailsId = useId();
    // A new repository opens to be filled; a saved one shows as one line until opened.
    const [open, setOpen] = useState(() => value.folder.trim() === '');
    const hasError = (['folder', 'name', 'mainBranch', 'key'] as const).some(
        (name) => repositoryErrorOf(errors, index, name) !== undefined,
    );
    // A repository with a problem opens so its message can be seen.
    useEffect(() => {
        if (hasError) setOpen(true);
    }, [hasError]);

    /** Fills the folder and its main branch, and the name when it is empty. */
    const fill = (path: string, mainBranch: string | null) => {
        const options = { shouldDirty: true, shouldValidate: form.formState.isSubmitted };
        form.setValue(`repositories.${index}.folder`, path, options);
        onFolder(path);
        if (mainBranch !== null) {
            form.setValue(`repositories.${index}.mainBranch`, mainBranch, options);
        }
        if (form.getValues(`repositories.${index}.name`).trim() === '') {
            form.setValue(`repositories.${index}.name`, folderName(path), options);
        }
        announce(t('chooseFolder.picked', { path }));
    };

    const onPickEnd = (end: PickFolderEnd) => {
        if (end.kind === 'pick' && end.pick.folder !== null) {
            fill(end.pick.folder.path, end.pick.folder.mainBranch);
        }
        setNotice(noticeOf(end));
    };

    return (
        <li
            aria-label={title}
            className="flex flex-col rounded-ctl border border-line bg-background p-3.5"
        >
            <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="-ms-1 size-8 shrink-0 p-0 text-muted-foreground"
                    aria-expanded={open}
                    aria-controls={detailsId}
                    aria-label={t(open ? 'repositories.collapse' : 'repositories.expand', {
                        title,
                    })}
                    onClick={() => setOpen((wasOpen) => !wasOpen)}
                >
                    <ChevronRight
                        aria-hidden="true"
                        className={`transition-transform duration-150 motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
                    />
                </Button>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <button
                        type="button"
                        className="min-w-0 cursor-pointer truncate text-start text-label text-foreground"
                        tabIndex={-1}
                        aria-hidden="true"
                        onClick={() => setOpen((wasOpen) => !wasOpen)}
                    >
                        {title}
                    </button>
                    {!open && value.folder.trim() !== '' && (
                        <span className="flex min-w-0 gap-1.5 font-mono text-mono-sm text-muted-foreground">
                            <span className="min-w-0 truncate" title={value.folder}>
                                {value.folder}
                            </span>
                            <span className="shrink-0">· {value.mainBranch}</span>
                        </span>
                    )}
                    <RepositoryKey
                        form={form}
                        index={index}
                        canEdit={canEdit}
                        onRenamed={() => {
                            onChange();
                            onKeyRenamed();
                        }}
                    />
                </div>
                <label className="flex min-h-8 items-center gap-2 text-small text-text-2">
                    <input
                        type="radio"
                        name={radioName}
                        className="size-4 accent-link"
                        checked={value.primary}
                        disabled={!canEdit}
                        onChange={onPrimary}
                        aria-describedby={`${radioName}-primary-hint`}
                    />
                    {t('repositories.primary')}
                </label>
                {canEdit && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="size-8 p-0 text-muted-foreground"
                        disabled={nodes !== null || !removable}
                        title={
                            nodes !== null ? t('repositories.usedByLabel', { nodes }) : undefined
                        }
                        aria-label={
                            nodes !== null
                                ? t('repositories.usedByLabel', { nodes })
                                : t('repositories.remove', { key: value.key || index + 1 })
                        }
                        onClick={onRemove}
                    >
                        <X aria-hidden="true" />
                    </Button>
                )}
            </div>
            {nodes !== null && (
                <span className="mt-3 flex min-w-0 items-center gap-1.5 text-small text-muted-foreground">
                    <Workflow aria-hidden="true" className="size-3.5" />
                    {t('repositories.usedBy', { nodes })}
                </span>
            )}
            {/* The fields slide open: the row grows from 0fr to 1fr, and while closed they are inert,
                out of the tab order and of what a screen reader reads. The inner padding keeps
                the fields' focus rings from being cut by the clip. */}
            <div
                id={detailsId}
                inert={!open}
                className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
                    open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                }`}
            >
                <div className="-mx-1 min-h-0 overflow-hidden px-1">
                    <div className="flex flex-col gap-3 pt-3 pb-1">
                        <div className="flex flex-col gap-2">
                            <Field
                                label={t('repositories.folder')}
                                error={repositoryErrorOf(errors, index, 'folder')}
                                labelAction={
                                    canEdit ? (
                                        <ChooseFolderButton
                                            workspaceId={workspaceId}
                                            worker={worker}
                                            repositoryLabel={title}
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
                                    {...form.register(`repositories.${index}.folder`, {
                                        onChange: (event: { target: { value: string } }) => {
                                            setNotice(null);
                                            onFolder(event.target.value);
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
                                        fill(root, mainBranch);
                                    }}
                                />
                            )}
                        </div>
                        <div className="grid items-start gap-3 min-[30rem]:grid-cols-2">
                            <Field
                                label={t('repositories.name')}
                                error={repositoryErrorOf(errors, index, 'name')}
                            >
                                <Input
                                    type="text"
                                    autoComplete="off"
                                    maxLength={60}
                                    placeholder={t('repositories.namePlaceholder')}
                                    {...form.register(`repositories.${index}.name`, { onChange })}
                                />
                            </Field>
                            <Field
                                label={t('repositories.mainBranch')}
                                error={repositoryErrorOf(errors, index, 'mainBranch')}
                            >
                                <Input
                                    type="text"
                                    autoComplete="off"
                                    spellCheck={false}
                                    className="font-mono text-mono"
                                    {...form.register(`repositories.${index}.mainBranch`, {
                                        onChange,
                                    })}
                                />
                            </Field>
                        </div>
                    </div>
                </div>
            </div>
        </li>
    );
}

/**
 * The repository's key as small text ("Used in conditions and scripts as `web`") with "Edit",
 * which opens a small field to rename it. A refused key keeps the field open with its message.
 */
function RepositoryKey({
    form,
    index,
    canEdit,
    onRenamed,
}: {
    readonly form: ProjectForm;
    readonly index: number;
    readonly canEdit: boolean;
    readonly onRenamed: () => void;
}) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const [editing, setEditing] = useState(false);
    const editButton = useRef<HTMLButtonElement>(null);
    const input = useRef<HTMLInputElement | null>(null);
    const hintId = useId();
    const key = form.watch(`repositories.${index}.key`);
    // "Edit" moves the focus into the key's field once.
    useEffect(() => {
        if (editing) input.current?.focus();
    }, [editing]);
    const error = repositoryErrorOf(form.formState.errors, index, 'key');

    const close = () => {
        setEditing(false);
        requestAnimationFrame(() => editButton.current?.focus());
    };

    if ((editing || error !== undefined) && canEdit) {
        const { ref, ...field } = form.register(`repositories.${index}.key`, {
            setValueAs: (typed: string) => typed.toLowerCase(),
            onChange: onRenamed,
        });
        return (
            <div className="mt-1 flex flex-col gap-1.5">
                <div className="flex flex-wrap items-end gap-2">
                    <Field label={t('repositories.key')} error={error} className="min-w-0">
                        <Input
                            type="text"
                            autoComplete="off"
                            spellCheck={false}
                            maxLength={MAX_REPOSITORY_KEY_LENGTH}
                            className="w-60 max-w-full font-mono text-mono"
                            aria-describedby={hintId}
                            ref={(element) => {
                                ref(element);
                                input.current = element;
                            }}
                            {...field}
                            onKeyDown={(event) => {
                                if (event.key !== 'Enter' && event.key !== 'Escape') return;
                                event.preventDefault();
                                if (error === undefined) close();
                            }}
                        />
                    </Field>
                    {error === undefined && (
                        <Button type="button" variant="secondary" size="sm" onClick={close}>
                            {t('repositories.keyDone')}
                        </Button>
                    )}
                </div>
                <p id={hintId} className="text-small text-muted-foreground">
                    {t('repositories.keyHint')}
                </p>
            </div>
        );
    }
    return (
        <p className="flex flex-wrap items-center gap-x-1.5 text-small text-muted-foreground">
            {key === '' ? (
                t('repositories.keyFromFolder')
            ) : (
                <span>
                    {t('repositories.keyUsedAs')}{' '}
                    <code className="font-mono text-mono-sm text-text-2">{key}</code>
                </span>
            )}
            {canEdit && key !== '' && (
                <Button
                    ref={editButton}
                    type="button"
                    variant="link"
                    size="sm"
                    className="text-small"
                    aria-label={t('repositories.keyEdit', { key })}
                    onClick={() => setEditing(true)}
                >
                    {t('repositories.keyEditShort')}
                </Button>
            )}
        </p>
    );
}

/** What the folder dialog left to say: not a repository, its root to use, or why it failed. */
function PickNoticeLine({
    notice,
    workerName,
    onUseRoot,
}: {
    readonly notice: PickNotice;
    readonly workerName: string;
    readonly onUseRoot: (root: string, mainBranch: string | null) => void;
}) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    if (notice.kind === 'repoRoot') {
        return (
            <div
                role="status"
                className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-ctl border border-line bg-muted-bg px-3 py-2 text-small text-text-2"
            >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span>{t('chooseFolder.insideRepo')}</span>
                    <span className="text-foreground">
                        {t('chooseFolder.useRoot')}{' '}
                        <code className="font-mono text-mono-sm">
                            <PathWithBreaks path={notice.root} />
                        </code>
                        ?
                    </span>
                </span>
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => onUseRoot(notice.root, notice.mainBranch)}
                >
                    {t('chooseFolder.useRootButton')}
                </Button>
            </div>
        );
    }
    const message =
        notice.kind === 'notGit'
            ? t('chooseFolder.notGit')
            : notice.kind === 'failed'
              ? notice.error === null
                  ? t('chooseFolder.failed', { worker: workerName })
                  : t('chooseFolder.failedWith', { worker: workerName, error: notice.error })
              : t(
                    notice.kind === 'offline'
                        ? 'chooseFolder.offlineNow'
                        : `chooseFolder.${notice.kind}`,
                    { worker: workerName },
                );
    return (
        <p role="alert" className="flex items-start gap-1.5 text-small text-err-text">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>{message}</span>
        </p>
    );
}

/** A path that may wrap after each separator, never inside a folder's name. */
function PathWithBreaks({ path }: { readonly path: string }) {
    const parts = path.split(/(?<=[\\/])/);
    return (
        <>
            {parts.map((part, at) => (
                <Fragment key={at}>
                    {part}
                    {at < parts.length - 1 && <wbr />}
                </Fragment>
            ))}
        </>
    );
}
