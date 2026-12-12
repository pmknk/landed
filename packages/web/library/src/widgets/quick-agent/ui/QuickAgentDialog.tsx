import {
    AgentModel,
    CreateAgentInput,
    FilesAccess,
    agentDefaults,
    type Agent,
    type SkillRef,
} from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Button,
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Field,
    Input,
    Switch,
} from '@landed/design-system';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, TranslatedMarkdownEditor, useAnnounce, useApiClient } from '@landed/web-shell';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import { HelpMeWrite } from '../../../entities/write-help';
import { useCreateAgent } from '../../../features/create-agent';
import { AgentSkillsField } from '../../../features/edit-agent';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { fieldErrorsOf, fieldMessage, type FieldErrors } from '../../../shared/lib/issue';
import { NATIVE_CHOICE } from '../../../shared/ui/text-styles';

const FORBIDDEN = 403;
const UNPROCESSABLE = 422;
const MODELS = AgentModel.options;

export interface QuickAgentDialogProps {
    readonly workspaceId: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** Once the agent is in the library, e.g. to pick it in a pipeline's agent block. */
    readonly onCreated: (agent: Agent) => void;
    /** The worker "Help me write" tries first (the project's). */
    readonly preferredWorkerId?: string | null;
}

/** What the compact form holds; everything else starts as a new agent's defaults. */
interface QuickDraft {
    readonly name: string;
    readonly description: string;
    readonly model: AgentModel;
    readonly filesAccess: FilesAccess;
    readonly subAgents: boolean;
    readonly skills: readonly SkillRef[];
    readonly instructions: string;
}

const EMPTY: QuickDraft = {
    name: '',
    description: '',
    model: AgentModel.enum.sonnet,
    filesAccess: FilesAccess.enum.edit,
    subAgents: false,
    skills: [],
    instructions: '',
};

/**
 * "New agent" without leaving the page (the pipeline map's agent block): a compact form with
 * the agent's name, description, model, file access, sub-agents, skills and instructions
 * ("Help me write"). "Create agent" adds it to the library with every other setting at a new
 * agent's defaults and hands it on; its full editor is on the Agents page. Owner/Admin only:
 * the API refuses anyone else (403), which the form says.
 */
export function QuickAgentDialog({
    workspaceId,
    open,
    onOpenChange,
    onCreated,
    preferredWorkerId = null,
}: QuickAgentDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('close')} className="max-w-[40rem] gap-0 p-0">
                {open && (
                    <QuickAgentForm
                        workspaceId={workspaceId}
                        preferredWorkerId={preferredWorkerId}
                        close={() => onOpenChange(false)}
                        onCreated={onCreated}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

function QuickAgentForm({
    workspaceId,
    preferredWorkerId,
    close,
    onCreated,
}: {
    readonly workspaceId: string;
    readonly preferredWorkerId: string | null;
    readonly close: () => void;
    readonly onCreated: (agent: Agent) => void;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const create = useCreateAgent(workspaceId);
    const api = useApiClient();
    const queryClient = useQueryClient();
    const [draft, setDraft] = useState<QuickDraft>(EMPTY);
    const [errors, setErrors] = useState<FieldErrors>({});
    const [failure, setFailure] = useState<'invalid' | 'notAllowed' | 'failed' | null>(null);
    const ids = { model: useId(), files: useId(), filesLabel: useId(), modelLabel: useId() };

    function change<K extends keyof QuickDraft>(key: K, value: QuickDraft[K]): void {
        setDraft((current) => ({ ...current, [key]: value }));
        if (errors[key] !== undefined) setErrors((current) => ({ ...current, [key]: undefined }));
    }

    async function submit(): Promise<void> {
        if (create.isPending) return;
        setFailure(null);
        const parsed = CreateAgentInput.safeParse({
            ...agentDefaults(),
            ...draft,
            skills: [...draft.skills],
            template: null,
        });
        if (!parsed.success) {
            setErrors(fieldErrorsOf(parsed.error));
            setFailure('invalid');
            return;
        }
        setErrors({});
        try {
            const agent = await create.mutateAsync(parsed.data);
            // In the agent list at once, so a picker that shows it does not wait for the reload.
            queryClient.setQueryData(agentQueries.list(api, workspaceId).queryKey, (list) =>
                list === undefined
                    ? list
                    : {
                          agents: [...list.agents.filter(({ id }) => id !== agent.id), agent].sort(
                              (a, b) => a.name.localeCompare(b.name),
                          ),
                      },
            );
            announce(t('newAgent.created', { name: agent.name }), { snackbar: 'ok' });
            onCreated(agent);
            close();
        } catch (error) {
            if (error instanceof ApiError && error.status === FORBIDDEN) {
                setFailure('notAllowed');
                return;
            }
            if (
                error instanceof ApiError &&
                error.status === UNPROCESSABLE &&
                error.fieldIssues.length > 0
            ) {
                setErrors(
                    Object.fromEntries(
                        error.fieldIssues.map(({ path, code }) => {
                            const field = String(path[0] ?? '');
                            return [field, fieldMessage(field, code)];
                        }),
                    ),
                );
                setFailure('invalid');
                return;
            }
            setFailure('failed');
        }
    }

    return (
        <form
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
        >
            <DialogHeader className="gap-1 px-6 pt-6">
                <DialogTitle className="text-h2">{t('quickAgent.title')}</DialogTitle>
                <DialogDescription>{t('quickAgent.description')}</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-4 px-6 py-5">
                <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                    <Field label={t('agent.name')} error={errors['name']}>
                        <Input
                            inputSize="sm"
                            value={draft.name}
                            autoComplete="off"
                            // The first thing to fill in; the dialog opened for it.
                            // eslint-disable-next-line jsx-a11y/no-autofocus
                            autoFocus
                            placeholder={t('quickAgent.namePlaceholder')}
                            onChange={(event) => change('name', event.target.value)}
                        />
                    </Field>
                    <Field label={t('agent.description')} error={errors['description']}>
                        <Input
                            inputSize="sm"
                            value={draft.description}
                            autoComplete="off"
                            placeholder={t('quickAgent.descriptionPlaceholder')}
                            onChange={(event) => change('description', event.target.value)}
                        />
                    </Field>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                    <fieldset className="m-0 min-w-0 border-0 p-0">
                        <legend id={ids.modelLabel} className="mb-1.5 text-small font-medium">
                            {t('agent.modelHeading')}
                        </legend>
                        <div className="flex flex-col gap-1">
                            {MODELS.map((model) => (
                                <label
                                    key={model}
                                    className="flex cursor-pointer items-baseline gap-2 text-small"
                                >
                                    <input
                                        type="radio"
                                        name={ids.model}
                                        value={model}
                                        checked={draft.model === model}
                                        onChange={() => change('model', model)}
                                        className={NATIVE_CHOICE}
                                    />
                                    <span>
                                        <span className="font-semibold">{t(`model.${model}`)}</span>{' '}
                                        <span className="text-muted-foreground">
                                            · {t(`agent.modelHint.${model}`)}
                                        </span>
                                    </span>
                                </label>
                            ))}
                        </div>
                    </fieldset>
                    <fieldset className="m-0 min-w-0 border-0 p-0">
                        <legend id={ids.filesLabel} className="mb-1.5 text-small font-medium">
                            {t('agent.files')}
                        </legend>
                        <div className="flex flex-col gap-1">
                            {FilesAccess.options.map((access) => (
                                <label
                                    key={access}
                                    className="flex cursor-pointer items-baseline gap-2 text-small"
                                >
                                    <input
                                        type="radio"
                                        name={ids.files}
                                        value={access}
                                        checked={draft.filesAccess === access}
                                        onChange={() => change('filesAccess', access)}
                                        className={NATIVE_CHOICE}
                                    />
                                    {access === FilesAccess.enum.read
                                        ? t('agent.filesRead')
                                        : t('quickAgent.filesEdit')}
                                </label>
                            ))}
                        </div>
                        <label className="mt-3 inline-flex cursor-pointer items-center gap-2.5 text-small">
                            <Switch
                                checked={draft.subAgents}
                                onChange={(event) => change('subAgents', event.target.checked)}
                            />
                            {t('agent.subAgentsToggle')}
                        </label>
                    </fieldset>
                </div>

                <Field
                    label={t('agent.instructions')}
                    error={errors['instructions']}
                    labelAction={
                        <HelpMeWrite
                            workspaceId={workspaceId}
                            preferredWorkerId={preferredWorkerId}
                            field="agentInstructions"
                            fieldLabel={t('agent.instructions')}
                            getValue={() => draft.instructions}
                            getContext={() => [
                                { label: 'Agent name', value: draft.name },
                                { label: 'Agent description', value: draft.description },
                                { label: 'Model', value: draft.model },
                            ]}
                            onApply={(text) => change('instructions', text)}
                        />
                    }
                >
                    <TranslatedMarkdownEditor
                        kind="agent-instructions"
                        fieldLabel={t('agent.instructions')}
                        rows={5}
                        value={draft.instructions}
                        placeholder={t('quickAgent.instructionsPlaceholder')}
                        onValueChange={(text) => change('instructions', text)}
                    />
                </Field>

                <section className="flex flex-col gap-2" aria-label={t('agent.skills')}>
                    <span className="text-small font-medium">{t('agent.skills')}</span>
                    <AgentSkillsField
                        workspaceId={workspaceId}
                        refs={draft.skills}
                        onChange={(refs) => change('skills', refs)}
                        readOnly={false}
                    />
                </section>

                <p className="text-small text-muted-foreground">{t('quickAgent.more')}</p>

                {failure && (
                    <Alert variant="err" role="alert">
                        <AlertDescription>
                            {failure === 'invalid'
                                ? t('agent.invalid')
                                : failure === 'notAllowed'
                                  ? t('readOnly')
                                  : t('failed')}
                        </AlertDescription>
                    </Alert>
                )}
            </DialogBody>
            <DialogFooter className="border-t border-line px-6 py-4">
                <Button type="button" variant="secondary" onClick={close}>
                    {t('cancel')}
                </Button>
                <Button type="submit" loading={create.isPending} loadingLabel="">
                    {t('quickAgent.create')}
                </Button>
            </DialogFooter>
        </form>
    );
}
