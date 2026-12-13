import {
    AgentModel,
    DEFAULT_AGENT_MINUTES,
    DEFAULT_AGENT_SPEND_USD,
    DEFAULT_AGENT_TURNS,
    FilesAccess,
    InternetAccess,
    LibraryErrorCode,
    SiteHost,
    blockToolNames,
    type Block,
    Agent,
} from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Badge,
    Button,
    Checkbox,
    Field,
    Input,
    Switch,
} from '@landed/design-system';
import { ApiError, TranslatedMarkdownEditor, useAnnounce } from '@landed/web-shell';
import { UserRound } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
    AgentIcon,
    AllCommandsBadge,
    ChecksField,
    MilestonesField,
    RulesField,
} from '../../../entities/agent';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { fieldErrorsOf, fieldMessage, type FieldErrors } from '../../../shared/lib/issue';
import { ChipListEditor } from '../../../shared/ui/ChipListEditor';
import { Code } from '../../../shared/ui/Code';
import { EditorSection } from '../../../shared/ui/EditorSection';
import { RailCard } from '../../../shared/ui/RailCard';
import { VersionsPanel } from '../../../shared/ui/VersionsPanel';
import { NATIVE_CHOICE } from '../../../shared/ui/text-styles';
import { AgentTestPanel } from '../../../entities/test-run';
import { useUpdateAgent } from '../api/update-agent.mutation';
import { draftOf, limitText, previewOf, updateOf, type AgentDraft } from '../model/agent-draft';
import { AgentCommandPreview } from './AgentCommandPreview';
import { AgentCommandsField } from './AgentCommandsField';
import { AgentInstructionsField } from './AgentInstructionsField';
import { AgentSkillsField } from './AgentSkillsField';
import { AgentToolsField } from './AgentToolsField';
import { AgentMcpServersField } from './AgentMcpServersField';
import { LimitField } from './LimitField';
import { HelpMeWrite } from '../../../entities/write-help';

const FORBIDDEN = 403;
const CONFLICT = 409;
const UNPROCESSABLE = 422;

/** Why the last save failed, when it did. */
type Failure =
    | 'invalid'
    | 'conflict'
    | 'notAllowed'
    | 'unknownSkill'
    | 'unknownBlock'
    | 'invalidRule'
    | 'failed';

const FAILURE_MESSAGE: Record<Failure, string> = {
    invalid: 'agent.invalid',
    conflict: 'agent.conflict',
    notAllowed: 'readOnly',
    unknownSkill: 'agent.unknownSkill',
    unknownBlock: 'agent.unknownBlock',
    invalidRule: 'agent.invalidRule',
    failed: 'failed',
};

const MODELS = AgentModel.options;

export interface AgentEditorProps {
    readonly workspaceId: string;
    /** The agent as last loaded. */
    readonly agent: Agent;
    /** The workspace's blocks, to pick tools from. */
    readonly blocks: readonly Block[];
    /** Only an Owner or an Admin may change it; anyone else sees it read-only. */
    readonly canEdit: boolean;
    /** Leaves the editor without saving. */
    readonly onCancel: () => void;
    /** Loads the agent again, after someone else saved it. */
    readonly onReload: () => void;
    /** More actions in the header, e.g. Delete. */
    readonly headerActions?: ReactNode;
    /** "Used in": the pipeline steps that run it, which the app composes from pipelines. */
    readonly usedIn?: ReactNode;
}

/**
 * An agent's editor: its tile, where it comes from, its name and version, Cancel and "Save
 * agent"; then About, Model, Instructions, What it can use (files, commands, internet, tools,
 * sub-agents), Skills and Limits; beside them, where it is used and the command line a worker
 * runs it with, updated as the person types. Save checks the draft with the API's schema and
 * marks refused fields; it saves on the version that was loaded, so a save after someone
 * else's is refused with "Reload". A Member sees it read-only.
 */
export function AgentEditor({
    workspaceId,
    agent,
    blocks,
    canEdit,
    onCancel,
    onReload,
    headerActions,
    usedIn,
}: AgentEditorProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const update = useUpdateAgent(workspaceId, agent.id);
    const [saved, setSaved] = useState(agent);
    const [draft, setDraft] = useState<AgentDraft>(() => draftOf(agent));
    const [errors, setErrors] = useState<FieldErrors>({});
    const [failure, setFailure] = useState<Failure | null>(null);
    const failureRef = useRef<HTMLDivElement>(null);
    const ids = {
        title: useId(),
        model: useId(),
        files: useId(),
        commands: useId(),
        internet: useId(),
        tools: useId(),
        subAgents: useId(),
    };
    const readOnly = !canEdit;

    function change<K extends keyof AgentDraft>(key: K, value: AgentDraft[K]): void {
        setDraft((current) => ({ ...current, [key]: value }));
        if (errors[key] !== undefined) setErrors((current) => ({ ...current, [key]: undefined }));
    }

    function fail(reason: Failure): void {
        setFailure(reason);
        requestAnimationFrame(() => failureRef.current?.focus());
    }

    async function save(): Promise<void> {
        if (update.isPending || readOnly) return;
        setFailure(null);
        const parsed = updateOf(draft, saved.version);
        if (!parsed.success) {
            setErrors(fieldErrorsOf(parsed.error));
            fail('invalid');
            return;
        }
        setErrors({});
        try {
            const next = await update.mutateAsync(parsed.data);
            setSaved(next);
            setDraft(draftOf(next));
            announce(t('agent.saved'), { snackbar: 'ok' });
        } catch (error) {
            if (!(error instanceof ApiError)) return fail('failed');
            if (error.status === CONFLICT) return fail('conflict');
            if (error.status === FORBIDDEN) return fail('notAllowed');
            if (error.code === LibraryErrorCode.enum.UnknownSkill) return fail('unknownSkill');
            if (error.code === LibraryErrorCode.enum.UnknownBlock) return fail('unknownBlock');
            if (error.code === LibraryErrorCode.enum.InvalidAgentRule) return fail('invalidRule');
            if (error.status === UNPROCESSABLE && error.fieldIssues.length > 0) {
                setErrors(
                    Object.fromEntries(
                        error.fieldIssues.map(({ path, code }) => {
                            const field = String(path[0] ?? '');
                            return [field, fieldMessage(field, code)];
                        }),
                    ),
                );
                return fail('invalid');
            }
            fail('failed');
        }
    }

    const eyebrow =
        saved.template === null
            ? t('agent.eyebrow')
            : saved.version > 1
              ? t('agent.eyebrowFromLandedEdited')
              : t('agent.eyebrowFromLanded');

    return (
        <form
            noValidate
            aria-labelledby={ids.title}
            onSubmit={(event) => {
                event.preventDefault();
                void save();
            }}
            className="grid gap-x-8 gap-y-6 min-[75rem]:grid-cols-[minmax(0,1fr)_19rem]"
        >
            <header className="flex flex-wrap items-center gap-4 border-b border-line pb-5 min-[75rem]:col-span-2">
                <AgentIcon template={saved.template} size="lg" />
                <div className="flex min-w-0 flex-1 flex-col">
                    <span className="text-caption font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                        {eyebrow}
                    </span>
                    <div className="flex flex-wrap items-baseline gap-2">
                        <h1
                            id={ids.title}
                            className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]"
                        >
                            {saved.name}
                        </h1>
                        <Badge>{t('agent.version', { version: saved.version })}</Badge>
                        {saved.commandsMode === 'all' && <AllCommandsBadge />}
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="secondary" onClick={onCancel}>
                        {t('agent.cancel')}
                    </Button>
                    {canEdit && (
                        <Button
                            type="submit"
                            loading={update.isPending}
                            loadingLabel={t('agent.saving')}
                        >
                            {t('agent.save')}
                        </Button>
                    )}
                    {headerActions}
                </div>
            </header>

            <div className="flex min-w-0 flex-col">
                {readOnly && (
                    <Alert className="mb-4">
                        <AlertDescription>{t('readOnly')}</AlertDescription>
                    </Alert>
                )}
                {failure && (
                    <div ref={failureRef} tabIndex={-1} className="mb-4 outline-none">
                        <Alert variant="err" role="alert">
                            <AlertDescription className="flex flex-wrap items-center gap-3">
                                <span className="flex-1">{t(FAILURE_MESSAGE[failure])}</span>
                                {failure === 'conflict' && (
                                    <Button type="button" variant="secondary" onClick={onReload}>
                                        {t('agent.reload')}
                                    </Button>
                                )}
                            </AlertDescription>
                        </Alert>
                    </div>
                )}

                <EditorSection title={t('agent.about')} text={t('agent.aboutText')}>
                    <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                        <Field label={t('agent.name')} error={errors['name']}>
                            <Input
                                value={draft.name}
                                readOnly={readOnly}
                                autoComplete="off"
                                onChange={(event) => change('name', event.target.value)}
                            />
                        </Field>
                        <Field
                            label={t('agent.description')}
                            error={errors['description']}
                            labelAction={
                                <HelpMeWrite
                                    workspaceId={workspaceId}
                                    field="agentDescription"
                                    fieldLabel={t('agent.description')}
                                    disabled={readOnly}
                                    getValue={() => draft.description}
                                    getContext={() => [
                                        { label: 'Agent name', value: draft.name },
                                        { label: 'Model', value: draft.model },
                                        {
                                            label: 'Instructions',
                                            value: draft.instructions.slice(0, 4000),
                                        },
                                    ]}
                                    onApply={(text) => change('description', text)}
                                />
                            }
                        >
                            <Input
                                value={draft.description}
                                readOnly={readOnly}
                                autoComplete="off"
                                onChange={(event) => change('description', event.target.value)}
                            />
                        </Field>
                    </div>
                </EditorSection>

                <EditorSection title={t('agent.modelHeading')} text={t('agent.modelText')}>
                    <fieldset className="m-0 min-w-0 border-0 p-0">
                        <legend className="sr-only">{t('agent.modelHeading')}</legend>
                        <div className="grid gap-2.5 sm:grid-cols-3">
                            {MODELS.map((model) => (
                                <label
                                    key={model}
                                    className={`flex cursor-pointer items-start gap-2.5 rounded-box border px-3 py-2.5 has-focus-visible:shadow-focus has-disabled:cursor-default ${
                                        draft.model === model
                                            ? 'border-indicator shadow-[0_0_0_1px_var(--indicator)]'
                                            : 'border-line hover:border-line-3'
                                    }`}
                                >
                                    <input
                                        type="radio"
                                        name={ids.model}
                                        value={model}
                                        checked={draft.model === model}
                                        disabled={readOnly && draft.model !== model}
                                        onChange={() => change('model', model)}
                                        className={NATIVE_CHOICE}
                                    />
                                    <span className="flex flex-col">
                                        <span className="font-semibold">{t(`model.${model}`)}</span>
                                        <span className="text-small text-muted-foreground">
                                            {t(`agent.modelHint.${model}`)}
                                        </span>
                                    </span>
                                </label>
                            ))}
                        </div>
                    </fieldset>
                </EditorSection>

                <EditorSection title={t('agent.instructions')} text={t('agent.instructionsText')}>
                    <Field
                        label={t('agent.instructions')}
                        labelHidden
                        error={errors['instructions']}
                        labelAction={
                            <HelpMeWrite
                                workspaceId={workspaceId}
                                field="agentInstructions"
                                fieldLabel={t('agent.instructions')}
                                disabled={readOnly}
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
                            editor="code"
                            kind="agent-instructions"
                            fieldLabel={t('agent.instructions')}
                            rows={10}
                            value={draft.instructions}
                            readOnly={readOnly}
                            onValueChange={(text) => change('instructions', text)}
                        />
                    </Field>
                </EditorSection>

                <EditorSection title={t('agent.canUse')} text={t('agent.canUseText')}>
                    <CanUseGroup
                        id={ids.files}
                        title={t('agent.files')}
                        text={t('agent.filesText')}
                    >
                        <div
                            role="radiogroup"
                            aria-labelledby={ids.files}
                            className="flex flex-col gap-1.5"
                        >
                            <RadioRow
                                name={ids.files}
                                checked={draft.filesAccess === FilesAccess.enum.read}
                                disabled={readOnly}
                                onChoose={() => change('filesAccess', FilesAccess.enum.read)}
                                label={t('agent.filesRead')}
                                hint={t('agent.filesReadText')}
                            />
                            <RadioRow
                                name={ids.files}
                                checked={draft.filesAccess === FilesAccess.enum.edit}
                                disabled={readOnly}
                                onChoose={() => change('filesAccess', FilesAccess.enum.edit)}
                                label={t('agent.filesEdit')}
                            />
                        </div>
                        <p className="text-small text-muted-foreground">
                            <Trans
                                t={t}
                                i18nKey="agent.filesNote"
                                components={{ code: <Code /> }}
                            />
                        </p>
                    </CanUseGroup>

                    <CanUseGroup
                        id={ids.commands}
                        title={t('agent.commands')}
                        text={t('agent.commandsText')}
                    >
                        <AgentCommandsField
                            labelledBy={ids.commands}
                            mode={draft.commandsMode}
                            commands={draft.commands}
                            onModeChange={(mode) => change('commandsMode', mode)}
                            onCommandsChange={(commands) => change('commands', commands)}
                            readOnly={readOnly}
                            error={errors['commands']}
                            allowed={
                                saved.commandsMode === 'all' &&
                                draft.commandsMode === 'all' &&
                                saved.commandsAllowedBy !== null &&
                                saved.commandsAllowedAt !== null
                                    ? { by: saved.commandsAllowedBy, at: saved.commandsAllowedAt }
                                    : null
                            }
                        />
                    </CanUseGroup>

                    <CanUseGroup
                        id={ids.internet}
                        title={t('agent.internet')}
                        text={t('agent.internetText')}
                    >
                        <div
                            role="radiogroup"
                            aria-labelledby={ids.internet}
                            className="flex flex-col gap-1.5"
                        >
                            <RadioRow
                                name={ids.internet}
                                checked={draft.internet === InternetAccess.enum.off}
                                disabled={readOnly}
                                onChoose={() => change('internet', InternetAccess.enum.off)}
                                label={t('agent.internetOff')}
                            />
                            <RadioRow
                                name={ids.internet}
                                checked={draft.internet === InternetAccess.enum.any}
                                disabled={readOnly}
                                onChoose={() => change('internet', InternetAccess.enum.any)}
                                label={t('agent.internetAny')}
                                hint={t('agent.internetAnyText')}
                            />
                            <RadioRow
                                name={ids.internet}
                                checked={draft.internet === InternetAccess.enum.sites}
                                disabled={readOnly}
                                onChoose={() => change('internet', InternetAccess.enum.sites)}
                                label={t('agent.internetSites')}
                            />
                        </div>
                        {draft.internet === InternetAccess.enum.sites && (
                            <div className="ps-6">
                                <ChipListEditor
                                    label={t('agent.internetSites')}
                                    items={draft.sites}
                                    onChange={(sites) => change('sites', sites)}
                                    schema={SiteHost}
                                    addLabel={t('agent.addSite')}
                                    newLabel={t('agent.newSite')}
                                    cancelLabel={t('cancel')}
                                    removeLabel={(site) => t('remove', { name: site })}
                                    issueMessage={(code) => fieldMessage('sites', code)}
                                    placeholder="docs.stripe.com"
                                    readOnly={readOnly}
                                    error={errors['sites']}
                                />
                            </div>
                        )}
                    </CanUseGroup>

                    <CanUseGroup
                        id={ids.tools}
                        title={t('agent.tools')}
                        text={t('agent.toolsText')}
                    >
                        <ul className="flex flex-col gap-2">
                            <li className="flex flex-wrap items-center gap-3 rounded-box border border-line px-3.5 py-2.5">
                                <span
                                    aria-hidden="true"
                                    className="inline-flex size-7 flex-none items-center justify-center rounded-[8px] bg-warn-bg text-warn-text"
                                >
                                    <UserRound className="size-3.5" strokeWidth={2} />
                                </span>
                                <span className="flex min-w-0 flex-1 flex-col">
                                    <span className="font-semibold">{t('agent.askPerson')}</span>
                                    <span className="text-small text-muted-foreground">
                                        {t('agent.askPersonText')}
                                    </span>
                                </span>
                                <span className="text-small text-warn-text">
                                    {t('agent.askPersonEffect')}
                                </span>
                            </li>
                            <AgentToolsField
                                toolIds={draft.tools}
                                blocks={blocks}
                                onChange={(tools) => change('tools', tools)}
                                readOnly={readOnly}
                            />
                        </ul>
                    </CanUseGroup>

                    <CanUseGroup
                        id={ids.subAgents}
                        title={t('agent.subAgents')}
                        text={t('agent.subAgentsText')}
                    >
                        <label className="inline-flex cursor-pointer items-center gap-2.5 has-disabled:cursor-default">
                            <Switch
                                checked={draft.subAgents}
                                disabled={readOnly}
                                onChange={(event) => change('subAgents', event.target.checked)}
                            />
                            {t('agent.subAgentsToggle')}
                        </label>
                        <p className="rounded-ctl bg-muted-bg px-3 py-2 text-small text-text-2">
                            <Trans t={t} i18nKey="agent.alwaysOn" components={{ code: <Code /> }} />
                        </p>
                        <p className="text-small text-muted-foreground">{t('agent.toolsChoice')}</p>
                    </CanUseGroup>
                </EditorSection>

                <EditorSection title={t('agentMcp.heading')} text={t('agentMcp.text')}>
                    <AgentMcpServersField
                        workspaceId={workspaceId}
                        value={draft.mcpServers}
                        onChange={(mcpServers) => change('mcpServers', mcpServers)}
                        readOnly={readOnly}
                    />
                </EditorSection>

                <EditorSection title={t('agent.skills')} text={t('agent.skillsText')}>
                    <AgentSkillsField
                        workspaceId={workspaceId}
                        refs={draft.skills}
                        onChange={(refs) => change('skills', refs)}
                        readOnly={readOnly}
                    />
                    <Checkbox
                        checked={draft.useRepositorySkills}
                        disabled={readOnly}
                        onChange={(event) => change('useRepositorySkills', event.target.checked)}
                        label={t('agent.repositorySkills')}
                        description={
                            <Trans
                                t={t}
                                i18nKey="agent.repositorySkillsText"
                                components={{ code: <Code /> }}
                            />
                        }
                    />
                </EditorSection>

                <EditorSection
                    title={t('agent.instructionRefs')}
                    text={t('agent.instructionRefsText')}
                >
                    <AgentInstructionsField
                        workspaceId={workspaceId}
                        refs={draft.instructionRefs}
                        onChange={(refs) => change('instructionRefs', refs)}
                        readOnly={readOnly}
                    />
                </EditorSection>

                <EditorSection title={t('agent.milestones')} text={t('agent.milestonesText')}>
                    <MilestonesField
                        milestones={draft.milestones}
                        readOnly={readOnly}
                        onChange={(milestones) => change('milestones', milestones)}
                    />
                    <SectionError message={errors['milestones']} />
                </EditorSection>

                <EditorSection title={t('agent.rules')} text={t('agent.rulesText')}>
                    <RulesField
                        rules={draft.rules}
                        milestones={draft.milestones}
                        blocks={blocks}
                        readOnly={readOnly}
                        onChange={(rules) => change('rules', rules)}
                    />
                    <SectionError message={errors['rules']} />
                </EditorSection>

                <EditorSection title={t('agent.check')} text={t('agent.checkText')}>
                    <ChecksField
                        checks={draft.checks}
                        outputs={null}
                        milestones={draft.milestones}
                        blocks={blocks}
                        readOnly={readOnly}
                        tries={{
                            value: draft.checkTries,
                            onChange: (tries) => change('checkTries', tries),
                        }}
                        onChange={(checks) => change('checks', checks)}
                    />
                    <SectionError message={errors['checks']} />
                </EditorSection>

                <EditorSection title={t('agent.limits')} text={t('agent.limitsText')}>
                    <div className="flex flex-wrap gap-x-6 gap-y-4">
                        <LimitField
                            label={t('agent.maxTurns')}
                            value={draft.maxTurns}
                            fallback={limitText('maxTurns', DEFAULT_AGENT_TURNS)}
                            error={errors['maxTurns']}
                            readOnly={readOnly}
                            inputMode="numeric"
                            className="w-36"
                            onChange={(value) => change('maxTurns', value)}
                        />
                        <LimitField
                            label={t('agent.maxSpend')}
                            value={draft.maxSpendUsd}
                            fallback={limitText('maxSpendUsd', DEFAULT_AGENT_SPEND_USD)}
                            error={errors['maxSpendUsd']}
                            readOnly={readOnly}
                            inputMode="decimal"
                            dollars
                            className="w-36"
                            onChange={(value) => change('maxSpendUsd', value)}
                        />
                        <LimitField
                            label={t('agent.maxMinutes')}
                            value={draft.maxMinutes}
                            fallback={limitText('maxMinutes', DEFAULT_AGENT_MINUTES)}
                            error={errors['maxMinutes']}
                            readOnly={readOnly}
                            inputMode="numeric"
                            className="w-36"
                            onChange={(value) => change('maxMinutes', value)}
                        />
                    </div>
                    <p className="text-small text-muted-foreground">{t('agent.maxMinutesText')}</p>
                    {(draft.maxTurns === null || draft.maxSpendUsd === null) && (
                        <Alert variant="warn">
                            <AlertDescription>{t('agent.noLimitWarning')}</AlertDescription>
                        </Alert>
                    )}
                </EditorSection>
            </div>

            <aside aria-label={t('agent.howItRuns')} className="flex min-w-0 flex-col gap-4">
                {canEdit && (
                    <AgentTestPanel
                        workspaceId={workspaceId}
                        agent={updateOf(draft, saved.version).data ?? null}
                    />
                )}
                <RailCard title={t('agent.usedIn')}>
                    {usedIn ?? (
                        <p className="text-small text-muted-foreground">{t('agent.usedInEmpty')}</p>
                    )}
                </RailCard>
                <VersionsPanel
                    workspaceId={workspaceId}
                    kind="agent"
                    itemId={saved.id}
                    current={saved}
                    schema={Agent}
                    canRestore={canEdit}
                    dirty={JSON.stringify(draft) !== JSON.stringify(draftOf(saved))}
                    onRestored={(next) => {
                        setSaved(next);
                        setDraft(draftOf(next));
                    }}
                />
                <AgentCommandPreview
                    workspaceId={workspaceId}
                    settings={previewOf(draft)}
                    mcpServers={draft.mcpServers}
                    toolNames={blockToolNames(
                        draft.tools.flatMap((id) => blocks.filter((block) => block.id === id)),
                    )}
                />
            </aside>
        </form>
    );
}

/** A section's save error, under its fields. */
function SectionError({ message }: { readonly message: string | undefined }) {
    if (message === undefined) return null;
    return (
        <p role="alert" className="text-small text-err-text">
            {message}
        </p>
    );
}

/** One group of "What it can use": its `h3` name and what it is about, then its controls. */
function CanUseGroup({
    id,
    title,
    text,
    children,
}: {
    readonly id: string;
    readonly title: string;
    readonly text: string;
    readonly children: ReactNode;
}) {
    return (
        <div className="flex flex-col gap-2 border-t border-line pt-4 first:border-t-0 first:pt-0">
            <div>
                <h3 id={id} className="font-semibold">
                    {title}
                </h3>
                <p className="text-small text-muted-foreground">{text}</p>
            </div>
            {children}
        </div>
    );
}

/** A native radio with its label and an optional hint below it. */
function RadioRow({
    name,
    checked,
    disabled,
    onChoose,
    label,
    hint,
}: {
    readonly name: string;
    readonly checked: boolean;
    readonly disabled: boolean;
    readonly onChoose: () => void;
    readonly label: string;
    readonly hint?: string;
}) {
    return (
        <label className="flex cursor-pointer items-start gap-2.5 has-disabled:cursor-default">
            <input
                type="radio"
                name={name}
                checked={checked}
                disabled={disabled && !checked}
                onChange={onChoose}
                className={NATIVE_CHOICE}
            />
            <span className="flex flex-col">
                <span>{label}</span>
                {hint && <span className="text-small text-muted-foreground">{hint}</span>}
            </span>
        </label>
    );
}
