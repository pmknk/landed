import {
    AgentMemoriesMode,
    MAX_TICKET_TYPES,
    TicketTypeColor,
    type Project,
} from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Button,
    Field,
    Input,
    SettingsSection,
    SettingsSectionBody,
    SettingsSectionFooter,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { ApiError, useAnnounce } from '@landed/web-shell';
import { Plus, X } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Controller, useFieldArray } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { PLAIN_TICKET_TYPE_TONE, TICKET_TYPE_TONE } from '../../../entities/project';
import { RepositoryPicker } from '../../../entities/repository';
import { PROJECTS_NAMESPACE } from '../../../shared/i18n/projects-messages';
import { apiFieldError, fieldErrorOf, useProjectForm } from '../../../shared/lib/project-form';
import { useUpdateProject } from '../api/update-project.mutation';
import { TicketBudgetField } from './TicketBudgetField';

const CONFLICT = 409;
/** The colour select's value for a type without a colour. */
const NO_COLOR = 'none';
const GENERIC_CONFLICT = 'Conflict';
/** The "Agent memories" heading's id: a pipeline's agent block links to it. */
const AGENT_MEMORIES_HEADING = 'agent-memories';
const MODE_LABEL = {
    needApproval: 'settings.agentMemoriesNeedApproval',
    saveDirectly: 'settings.agentMemoriesSaveDirectly',
} as const;
const MODE_TEXT = {
    needApproval: 'settings.agentMemoriesNeedApprovalText',
    saveDirectly: 'settings.agentMemoriesSaveDirectlyText',
} as const;

/** What went wrong with the last save, beyond a marked field. */
const SaveProblem = { None: 'none', Conflict: 'conflict', Failed: 'failed' } as const;
type SaveProblem = (typeof SaveProblem)[keyof typeof SaveProblem];

export interface ProjectSettingsFormProps {
    readonly workspaceId: string;
    readonly project: Project;
    /** Whether the person may change it; a Member sees the settings read-only. */
    readonly canEdit: boolean;
    /** Loads the project as stored now, after someone else saved it. */
    readonly onReload: () => void;
}

/**
 * The project's settings in three sections, "General" (name, key, description), "Repositories"
 * (its default repositories, picked from the workspace's or made here; the first is primary;
 * none is fine), "Spending" (an optional max spend per ticket) and "Ticket types" (each with an
 * optional colour), saved together as the next
 * version. A save after someone else's asks to reload; a key another project has, or a deleted
 * repository, is marked on its field.
 */
export function ProjectSettingsForm({
    workspaceId,
    project,
    canEdit,
    onReload,
}: ProjectSettingsFormProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const announce = useAnnounce();
    const update = useUpdateProject(workspaceId, project.id);
    const [problem, setProblem] = useState<SaveProblem>(SaveProblem.None);
    const repositoriesHintId = useId();
    const form = useProjectForm({
        name: project.name,
        key: project.key,
        repositoryIds: [...project.repositoryIds],
        description: project.description,
        ticketTypes: project.ticketTypes.map((type) => ({ ...type })),
        maxSpendPerTicketUsd: project.maxSpendPerTicketUsd,
        agentMemories: project.agentMemories,
    });
    const types = useFieldArray({ control: form.control, name: 'ticketTypes' });
    const { errors } = form.formState;
    const clear = () => setProblem(SaveProblem.None);

    const saveIfValid = form.handleSubmit(
        async (values) => {
            if (update.isPending) return;
            clear();
            try {
                const saved = await update.mutateAsync({ ...values, version: project.version });
                form.reset({ ...values, repositoryIds: [...saved.repositoryIds] });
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
                    title={t('settings.repositories')}
                    description={t('settings.repositoriesText')}
                >
                    <SettingsSectionBody>
                        <p id={repositoriesHintId} className="sr-only">
                            {t('settings.repositoriesText')}
                        </p>
                        <Controller
                            control={form.control}
                            name="repositoryIds"
                            render={({ field }) => (
                                <RepositoryPicker
                                    workspaceId={workspaceId}
                                    value={field.value ?? []}
                                    onChange={(ids) => {
                                        clear();
                                        field.onChange(ids);
                                    }}
                                    canEdit={canEdit}
                                    describedBy={repositoriesHintId}
                                />
                            )}
                        />
                        {fieldErrorOf(errors, 'repositoryIds') && (
                            <p role="alert" className="text-small text-err-text">
                                {fieldErrorOf(errors, 'repositoryIds')}
                            </p>
                        )}
                    </SettingsSectionBody>
                </SettingsSection>
                <SettingsSection
                    title={t('settings.spending')}
                    description={t('settings.spendingText')}
                >
                    <SettingsSectionBody>
                        <Controller
                            control={form.control}
                            name="maxSpendPerTicketUsd"
                            render={({ field }) => (
                                <TicketBudgetField
                                    value={field.value}
                                    error={fieldErrorOf(errors, 'maxSpendPerTicketUsd')}
                                    disabled={!canEdit}
                                    onChange={(value) => {
                                        clear();
                                        field.onChange(value);
                                    }}
                                />
                            )}
                        />
                    </SettingsSectionBody>
                </SettingsSection>
                <SettingsSection
                    title={t('settings.agentMemories')}
                    description={t('settings.agentMemoriesText')}
                    headingId={AGENT_MEMORIES_HEADING}
                >
                    <SettingsSectionBody>
                        <Controller
                            control={form.control}
                            name="agentMemories"
                            render={({ field }) => (
                                <fieldset className="flex flex-col gap-3">
                                    <legend className="sr-only">
                                        {t('settings.agentMemories')}
                                    </legend>
                                    {AgentMemoriesMode.options.map((mode) => (
                                        <label key={mode} className="flex items-start gap-2.5">
                                            <input
                                                type="radio"
                                                name={field.name}
                                                value={mode}
                                                checked={(field.value ?? 'needApproval') === mode}
                                                className="mt-0.5 size-4 shrink-0 accent-primary disabled:opacity-50"
                                                onChange={() => {
                                                    clear();
                                                    field.onChange(mode);
                                                }}
                                            />
                                            <span className="flex flex-col">
                                                <span className="font-medium">
                                                    {t(MODE_LABEL[mode])}
                                                </span>
                                                <span className="text-small text-muted-foreground">
                                                    {t(MODE_TEXT[mode])}
                                                </span>
                                            </span>
                                        </label>
                                    ))}
                                </fieldset>
                            )}
                        />
                    </SettingsSectionBody>
                </SettingsSection>
                <SettingsSection
                    title={t('settings.ticketTypes')}
                    description={t('settings.ticketTypesText')}
                >
                    <SettingsSectionBody>
                        <ul aria-label={t('settings.ticketTypes')} className="flex flex-col gap-2">
                            {types.fields.map((type, index) => (
                                <li key={type.id} className="flex items-center gap-2">
                                    <Input
                                        type="text"
                                        autoComplete="off"
                                        maxLength={30}
                                        className="max-w-64"
                                        aria-label={t('settings.typeName', { index: index + 1 })}
                                        aria-invalid={
                                            errors.ticketTypes?.[index]?.name ? true : undefined
                                        }
                                        {...form.register(`ticketTypes.${index}.name`, {
                                            onChange: clear,
                                        })}
                                    />
                                    <Controller
                                        control={form.control}
                                        name={`ticketTypes.${index}.color`}
                                        render={({ field }) => (
                                            <Select
                                                value={field.value ?? NO_COLOR}
                                                disabled={!canEdit}
                                                onValueChange={(value) => {
                                                    clear();
                                                    const parsed = TicketTypeColor.safeParse(value);
                                                    field.onChange(
                                                        parsed.success ? parsed.data : null,
                                                    );
                                                }}
                                            >
                                                <SelectTrigger
                                                    className="w-36"
                                                    aria-label={t('settings.typeColor', {
                                                        name: form.watch(
                                                            `ticketTypes.${index}.name`,
                                                        ),
                                                    })}
                                                >
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {[NO_COLOR, ...TicketTypeColor.options].map(
                                                        (color) => (
                                                            <SelectItem key={color} value={color}>
                                                                <span className="inline-flex items-center gap-2">
                                                                    <span
                                                                        aria-hidden="true"
                                                                        className={`size-3 rounded-full border ${
                                                                            color === NO_COLOR
                                                                                ? PLAIN_TICKET_TYPE_TONE
                                                                                : TICKET_TYPE_TONE[
                                                                                      color as TicketTypeColor
                                                                                  ]
                                                                        }`}
                                                                    />
                                                                    {t(`settings.colors.${color}`)}
                                                                </span>
                                                            </SelectItem>
                                                        ),
                                                    )}
                                                </SelectContent>
                                            </Select>
                                        )}
                                    />
                                    {canEdit && (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            className="size-8 p-0 text-muted-foreground"
                                            aria-label={t('settings.removeType', {
                                                name: form.watch(`ticketTypes.${index}.name`),
                                            })}
                                            onClick={() => {
                                                clear();
                                                types.remove(index);
                                            }}
                                        >
                                            <X aria-hidden="true" />
                                        </Button>
                                    )}
                                </li>
                            ))}
                        </ul>
                        {types.fields.length === 0 && (
                            <p className="text-muted-foreground">{t('settings.noTypes')}</p>
                        )}
                        {errors.ticketTypes && (
                            <p role="alert" className="text-small text-err-text">
                                {t('settings.ticketTypesInvalid')}
                            </p>
                        )}
                        {canEdit && types.fields.length < MAX_TICKET_TYPES && (
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                className="self-start"
                                onClick={() => {
                                    clear();
                                    types.append({ name: '', color: null });
                                }}
                            >
                                <Plus aria-hidden="true" />
                                {t('settings.addType')}
                            </Button>
                        )}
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
