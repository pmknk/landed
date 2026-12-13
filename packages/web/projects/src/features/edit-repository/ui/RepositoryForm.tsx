import type { Repository, RepositoryUse, WorkerSummary } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Button,
    Field,
    Switch,
    Input,
    SettingsSection,
    SettingsSectionBody,
    SettingsSectionFooter,
} from '@landed/design-system';
import { ApiError, useAnnounce } from '@landed/web-shell';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { PROJECTS_NAMESPACE } from '../../../shared/i18n/projects-messages';
import {
    apiRepositoryError,
    repositoryFieldError,
    repositoryInUseOf,
    repositoryUseText,
    useRepositoryForm,
} from '../../../shared/lib/repository-form';
import { useUpdateRepository } from '../api/repository.mutations';
import { fillFromFolder } from '../../../shared/lib/fill-from-folder';
import { LocationsField } from '../../../shared/ui/LocationsField';
import { RepositoryKeyField } from '../../../shared/ui/RepositoryKeyField';

const CONFLICT = 409;
const GENERIC_CONFLICT = 'Conflict';

/** What went wrong with the last save, beyond a marked field. */
const SaveProblem = { None: 'none', Conflict: 'conflict', Failed: 'failed' } as const;
type SaveProblem = (typeof SaveProblem)[keyof typeof SaveProblem];

export interface RepositoryFormProps {
    readonly workspaceId: string;
    readonly repository: Repository;
    readonly workers: readonly WorkerSummary[];
    /** The keys the workspace's other repositories have. */
    readonly takenKeys: ReadonlySet<string>;
    /** Whether the person may change it; a Member sees it read-only. */
    readonly canEdit: boolean;
    /** Loads the repository as stored now, after someone else saved it. */
    readonly onReload: () => void;
}

/**
 * A repository's settings in two sections, saved together as its next version: "General" (its
 * name, its key as small text with Edit, its main branch and its remote) and "Locations" (its
 * folder on each worker, with "Choose in Finder"). A save after someone else's asks to reload;
 * a key another repository has, or a deleted worker, is marked on its field; renaming a key
 * that steps use lists them.
 */
export function RepositoryForm({
    workspaceId,
    repository,
    workers,
    takenKeys,
    canEdit,
    onReload,
}: RepositoryFormProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const announce = useAnnounce();
    const update = useUpdateRepository(workspaceId, repository.id);
    const [problem, setProblem] = useState<SaveProblem>(SaveProblem.None);
    const [inUse, setInUse] = useState<readonly RepositoryUse[] | null>(null);
    const form = useRepositoryForm({
        key: repository.key,
        name: repository.name,
        mainBranch: repository.mainBranch,
        remoteUrl: repository.remoteUrl,
        locations: repository.locations.map((location) => ({ ...location })),
        useMcpJson: repository.useMcpJson,
    });
    const { errors } = form.formState;
    const clear = () => {
        setProblem(SaveProblem.None);
        setInUse(null);
    };

    const saveIfValid = form.handleSubmit(
        async (values) => {
            if (update.isPending) return;
            clear();
            try {
                const saved = await update.mutateAsync({ ...values, version: repository.version });
                form.reset({
                    key: saved.key,
                    name: saved.name,
                    mainBranch: saved.mainBranch,
                    remoteUrl: saved.remoteUrl,
                    locations: saved.locations.map((location) => ({ ...location })),
                    useMcpJson: saved.useMcpJson,
                });
                announce(t('repository.saved'), { snackbar: 'ok' });
            } catch (error) {
                const uses = repositoryInUseOf(error);
                const refusal = apiRepositoryError(error);
                if (uses) {
                    setInUse(uses);
                } else if (refusal) {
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
                        <span className="min-w-0 flex-1">{t('repository.conflict')}</span>
                        <Button type="button" variant="secondary" size="sm" onClick={onReload}>
                            {t('settings.reload')}
                        </Button>
                    </AlertDescription>
                </Alert>
            )}
            {inUse && (
                <Alert variant="err" className="border-err-line">
                    <AlertDescription className="text-err-text">
                        {t('repository.keyInUse', {
                            uses: inUse.map(repositoryUseText).join(', '),
                        })}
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
                    description={t('repository.generalText')}
                >
                    <SettingsSectionBody>
                        <Field
                            label={t('repositories.name')}
                            error={repositoryFieldError(errors, 'name')}
                        >
                            <Input
                                type="text"
                                autoComplete="off"
                                maxLength={60}
                                placeholder={t('repository.namePlaceholder')}
                                {...form.register('name', { onChange: clear })}
                            />
                        </Field>
                        <RepositoryKeyField form={form} canEdit={canEdit} onRenamed={clear} />
                        <div className="grid items-start gap-3 min-[34rem]:grid-cols-2">
                            <Field
                                label={t('repositories.mainBranch')}
                                description={t('newProject.mainBranchHint')}
                                error={repositoryFieldError(errors, 'mainBranch')}
                            >
                                <Input
                                    type="text"
                                    autoComplete="off"
                                    spellCheck={false}
                                    className="font-mono text-mono"
                                    {...form.register('mainBranch', { onChange: clear })}
                                />
                            </Field>
                            <Field
                                label={t('repository.remoteUrl')}
                                description={t('repository.remoteUrlHint')}
                                error={repositoryFieldError(errors, 'remoteUrl')}
                            >
                                <Input
                                    type="text"
                                    autoComplete="off"
                                    spellCheck={false}
                                    className="font-mono text-mono"
                                    placeholder="git@github.com:acme/web.git"
                                    {...form.register('remoteUrl', {
                                        onChange: clear,
                                        setValueAs: (value: string | null) =>
                                            value === null || value.trim() === '' ? null : value,
                                    })}
                                />
                            </Field>
                        </div>
                    </SettingsSectionBody>
                </SettingsSection>
                <SettingsSection
                    title={t('repository.mcpJson.heading')}
                    description={t('repository.mcpJson.text')}
                >
                    <SettingsSectionBody>
                        <div className="flex items-start gap-3">
                            <Switch
                                id="repository-use-mcp-json"
                                className="mt-0.5"
                                disabled={!canEdit}
                                aria-describedby="repository-use-mcp-json-help"
                                {...form.register('useMcpJson')}
                            />
                            <div className="flex flex-col">
                                <label htmlFor="repository-use-mcp-json" className="font-medium">
                                    {t('repository.mcpJson.label')}
                                </label>
                                <p
                                    id="repository-use-mcp-json-help"
                                    className="text-small text-muted-foreground"
                                >
                                    {t('repository.mcpJson.help')}
                                </p>
                            </div>
                        </div>
                    </SettingsSectionBody>
                </SettingsSection>
                <SettingsSection
                    title={t('repository.locations')}
                    description={t('repository.locationsText')}
                >
                    <SettingsSectionBody>
                        <LocationsField
                            form={form}
                            workspaceId={workspaceId}
                            workers={workers}
                            canEdit={canEdit}
                            onChange={clear}
                            onFolder={(picked) =>
                                fillFromFolder(form, picked, {
                                    keyFollows: false,
                                    nameFollows: false,
                                    isNew: false,
                                    takenKeys,
                                })
                            }
                        />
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
