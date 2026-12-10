import {
    DEFAULT_MAIN_BRANCH,
    MAX_PROJECT_REPOSITORIES,
    repositoryKeyFromFolder,
    type RepositoryUse,
} from '@landed/contracts';
import { Button, Field, Input } from '@landed/design-system';
import { Plus, Workflow, X } from 'lucide-react';
import { useId, useRef } from 'react';
import { useFieldArray, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { ProjectSettings } from '@landed/contracts';
import { PROJECTS_NAMESPACE } from '../i18n/projects-messages';
import {
    repositoriesErrorOf,
    repositoryErrorOf,
    type ProjectFormValues,
} from '../lib/project-form';

export interface RepositoriesFieldProps {
    readonly form: UseFormReturn<ProjectFormValues, unknown, ProjectSettings>;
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

/**
 * A project's repositories, one card each: its folder on the worker, its key (suggested from
 * the folder until it is typed), an optional name, its main branch, and whether it is the
 * primary one (a radio across the cards). A repository the pipeline uses cannot be removed:
 * the blocks that use it are listed instead.
 */
export function RepositoriesField({
    form,
    canEdit,
    onChange,
    onPrimaryFolder,
    uses = [],
}: RepositoriesFieldProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const radioName = useId();
    const repositories = useFieldArray({ control: form.control, name: 'repositories' });
    const values = form.watch('repositories');
    const { errors } = form.formState;
    // The cards whose key the person typed: those keys no longer follow the folder.
    const keyTyped = useRef(new Set<string>());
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
        if (keyTyped.current.has(id)) return;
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
                    const label = t('repositories.repository', { index: index + 1 });
                    return (
                        <li
                            key={field.id}
                            aria-label={label}
                            className="flex flex-col gap-3 rounded-ctl border border-line bg-background p-3.5"
                        >
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                                <span className="font-mono text-mono-sm text-muted-foreground">
                                    {key || t('repositories.untitled')}
                                </span>
                                <label className="flex items-center gap-2 text-small text-text-2">
                                    <input
                                        type="radio"
                                        name={radioName}
                                        className="size-4 accent-link"
                                        checked={value?.primary === true}
                                        disabled={!canEdit}
                                        onChange={() => setPrimary(index)}
                                        aria-describedby={`${radioName}-primary-hint`}
                                    />
                                    {t('repositories.primary')}
                                </label>
                                {usedBy.length > 0 && (
                                    <span className="flex min-w-0 items-center gap-1.5 text-small text-muted-foreground">
                                        <Workflow aria-hidden="true" className="size-3.5" />
                                        {t('repositories.usedBy', { nodes })}
                                    </span>
                                )}
                                {canEdit && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="ml-auto size-8 p-0 text-muted-foreground"
                                        disabled={
                                            usedBy.length > 0 || repositories.fields.length === 1
                                        }
                                        title={
                                            usedBy.length > 0
                                                ? t('repositories.usedByLabel', { nodes })
                                                : undefined
                                        }
                                        aria-label={
                                            usedBy.length > 0
                                                ? t('repositories.usedByLabel', { nodes })
                                                : t('repositories.remove', {
                                                      key: key || index + 1,
                                                  })
                                        }
                                        onClick={() => {
                                            onChange();
                                            const wasPrimary = value?.primary === true;
                                            keyTyped.current.delete(field.id);
                                            repositories.remove(index);
                                            if (wasPrimary) {
                                                form.setValue('repositories.0.primary', true, {
                                                    shouldDirty: true,
                                                });
                                            }
                                        }}
                                    >
                                        <X aria-hidden="true" />
                                    </Button>
                                )}
                            </div>
                            <Field
                                label={t('repositories.folder')}
                                error={repositoryErrorOf(errors, index, 'folder')}
                            >
                                <Input
                                    type="text"
                                    autoComplete="off"
                                    spellCheck={false}
                                    className="font-mono text-mono"
                                    placeholder={t('repositories.folderPlaceholder')}
                                    {...form.register(`repositories.${index}.folder`, {
                                        onChange: (event: { target: { value: string } }) =>
                                            followFolder(index, field.id, event.target.value),
                                    })}
                                />
                            </Field>
                            <div className="grid items-start gap-3 min-[30rem]:grid-cols-3">
                                <Field
                                    label={t('repositories.key')}
                                    error={repositoryErrorOf(errors, index, 'key')}
                                >
                                    <Input
                                        type="text"
                                        autoComplete="off"
                                        spellCheck={false}
                                        maxLength={30}
                                        className="font-mono text-mono"
                                        {...form.register(`repositories.${index}.key`, {
                                            setValueAs: (typed: string) => typed.toLowerCase(),
                                            onChange: () => {
                                                onChange();
                                                keyTyped.current.add(field.id);
                                            },
                                        })}
                                    />
                                </Field>
                                <Field
                                    label={t('repositories.name')}
                                    error={repositoryErrorOf(errors, index, 'name')}
                                >
                                    <Input
                                        type="text"
                                        autoComplete="off"
                                        maxLength={60}
                                        placeholder={t('repositories.namePlaceholder')}
                                        {...form.register(`repositories.${index}.name`, {
                                            onChange,
                                        })}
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
                        </li>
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
