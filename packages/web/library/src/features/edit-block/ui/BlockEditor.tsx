import { Link } from '@tanstack/react-router';
import {
    HttpMethod,
    ScriptLanguage,
    blockToolName,
    mcpToolNameOf,
    placeholdersOf,
    scriptInputVariable,
    secretsOf,
    Block,
    type Agent,
    type WorkerBlock,
} from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Badge,
    Button,
    Checkbox,
    Field,
    Input,
    jsonProblemsOf,
    SegmentedControl,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { ApiError, TranslatedCodeEditor, useAnnounce } from '@landed/web-shell';
import { Bot, ShieldAlert } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { BlockIcon } from '../../../entities/block';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { Code } from '../../../shared/ui/Code';
import { EditorSection } from '../../../shared/ui/EditorSection';
import { RailCard } from '../../../shared/ui/RailCard';
import { SecretAvailability } from './SecretAvailability';
import { VersionsPanel } from '../../../shared/ui/VersionsPanel';
import { TEXTAREA } from '../../../shared/ui/text-styles';
import { BlockTestPanel } from '../../../entities/test-run';
import { useUpdateBlock } from '../../../entities/block';
import {
    blockErrorsOf,
    draftOf,
    refusalsOf,
    settingsOf,
    updateOf,
    type BlockDraft,
    type BlockErrors,
} from '../model/block-draft';
import { AddButton } from './AddButton';
import { HeadersField } from './HeadersField';
import { InputsField } from './InputsField';
import { McpServerFields } from './McpServerFields';
import { OutputsField } from './OutputsField';
import { HelpMeWrite } from '../../../entities/write-help';

const FORBIDDEN = 403;
const CONFLICT = 409;
const UNPROCESSABLE = 422;

/** Why the last save failed, when it did. */
type Failure = 'invalid' | 'conflict' | 'notAllowed' | 'failed';

const FAILURE_MESSAGE: Record<Failure, string> = {
    invalid: 'block.invalid',
    conflict: 'block.conflict',
    notAllowed: 'readOnly',
    failed: 'failed',
};

/** An HTTP body's `{name}` placeholders, filled from the inputs. */
const BODY_TOKENS = /\{[a-z][a-z0-9_]*\}/g;

/** The code editor's language of each script language. */
const SCRIPT_EDITOR_LANGUAGE = {
    bash: 'bash',
    node: 'javascript',
    python: 'python',
} as const;

/** How a script of each language reads an input's environment variable. */
const SCRIPT_INPUT_READ: Record<keyof typeof SCRIPT_EDITOR_LANGUAGE, (name: string) => string> = {
    bash: (variable) => `"$${variable}"`,
    node: (variable) => `process.env.${variable}`,
    python: (variable) => `os.environ["${variable}"]`,
};

/** Whether an HTTP body is meant as JSON: a JSON content type, or it starts like JSON. */
function isJsonBody(body: string, headers: BlockDraft['request']['headers']): boolean {
    const type = headers.find(({ name }) => name.trim().toLowerCase() === 'content-type');
    if (type && typeof type.value === 'string') return type.value.toLowerCase().includes('json');
    return /^\s*[[{]/.test(body);
}

/** The methods that send no body. */
const NO_BODY: readonly HttpMethod[] = [HttpMethod.enum.GET, HttpMethod.enum.DELETE];

export interface BlockEditorProps {
    readonly workspaceId: string;
    /** The block as last loaded: an HTTP, script or MCP block. */
    readonly block: WorkerBlock;
    /** The workspace's agents, for "Used in". */
    readonly agents: readonly Agent[];
    /** Only an Owner or an Admin may change it; anyone else sees it read-only. */
    readonly canEdit: boolean;
    /** Leaves the editor without saving. */
    readonly onCancel: () => void;
    /** Loads the block again, after someone else saved it. */
    readonly onReload: () => void;
    /** More actions in the header, e.g. Delete. */
    readonly headerActions?: ReactNode;
    /** The pipelines that use it, which the app composes from pipelines; above its agents. */
    readonly usedInPipelines?: ReactNode;
}

/**
 * A block's editor: its kind's tile, "HTTP request block" or "Script block", its name and
 * version, Cancel and "Save block"; then About (name, when to use it), Inputs, the Request
 * (method, URL, headers, time limit, retries, body) or the Script (language, code or repository
 * file, time limit), Outputs and Use as; beside them, a test run (with tickets), how it is
 * used, where, and the worker secrets an HTTP block reads. Save checks the draft with the API's
 * schema and marks refused fields; it saves on the version that was loaded, so a save after
 * someone else's is refused with "Reload". A Member sees it read-only.
 */
export function BlockEditor({
    workspaceId,
    block,
    agents,
    canEdit,
    onCancel,
    onReload,
    headerActions,
    usedInPipelines,
}: BlockEditorProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const update = useUpdateBlock(workspaceId, block.id);
    const [saved, setSaved] = useState<WorkerBlock>(block);
    const [draft, setDraft] = useState<BlockDraft>(() => draftOf(block));
    const [errors, setErrors] = useState<BlockErrors>({});
    const [failure, setFailure] = useState<Failure | null>(null);
    const failureRef = useRef<HTMLDivElement>(null);
    const titleId = useId();
    const readOnly = !canEdit;
    const http = draft.kind === 'http';
    const mcp = draft.kind === 'mcp';
    const usedBy = agents.filter((agent) => agent.tools.includes(block.id));

    function change<K extends keyof BlockDraft>(key: K, value: BlockDraft[K]): void {
        setDraft((current) => ({ ...current, [key]: value }));
        if (Object.keys(errors).some((path) => path === key || path.startsWith(`${key}.`))) {
            setErrors((current) =>
                Object.fromEntries(
                    Object.entries(current).filter(
                        ([path]) => path !== key && !path.startsWith(`${key}.`),
                    ),
                ),
            );
        }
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
            setErrors(blockErrorsOf(refusalsOf(parsed.error)));
            fail('invalid');
            return;
        }
        setErrors({});
        try {
            const next = await update.mutateAsync(parsed.data);
            if (next.kind === 'subpipeline') return;
            setSaved(next);
            setDraft(draftOf(next));
            announce(t('block.saved'), { snackbar: 'ok' });
        } catch (error) {
            if (!(error instanceof ApiError)) return fail('failed');
            if (error.status === CONFLICT) return fail('conflict');
            if (error.status === FORBIDDEN) return fail('notAllowed');
            if (error.status === UNPROCESSABLE && error.fieldIssues.length > 0) {
                setErrors(blockErrorsOf(error.fieldIssues));
                return fail('invalid');
            }
            fail('failed');
        }
    }

    // Placeholders the request uses that are not inputs yet, to add as inputs.
    const inputNames = new Set(draft.inputs.map(({ name }) => name));
    const missingInputs = http
        ? [
              ...new Set(
                  [
                      draft.request.url,
                      draft.request.body,
                      ...draft.request.headers.flatMap(({ value }) =>
                          typeof value === 'string' ? [value] : [],
                      ),
                  ].flatMap(placeholdersOf),
              ),
          ].filter((name) => !inputNames.has(name))
        : [];
    const jsonBody =
        http &&
        !NO_BODY.includes(draft.request.method) &&
        isJsonBody(draft.request.body, draft.request.headers);
    const bodyProblems = jsonBody
        ? jsonProblemsOf(draft.request.body, { tokens: BODY_TOKENS })
        : [];
    const firstBodyProblem = bodyProblems[0];
    const scriptLanguage = draft.script.language === 'repo-file' ? 'bash' : draft.script.language;
    const outputFields = draft.outputs.flatMap((output) =>
        output.fields.map((field) => ({
            name: field.name,
            type: output.label,
            description: field.source,
        })),
    );
    const settings = settingsOf(draft);
    const secrets = (
        http
            ? secretsOf(draft.request.headers)
            : mcp
              ? [
                    ...new Set([
                        ...secretsOf(draft.mcp.server.env),
                        ...secretsOf(draft.mcp.server.headers),
                    ]),
                ]
              : []
    ).filter((name) => name !== '');
    const toolName = mcp
        ? mcpToolNameOf(draft.mcp.server.name, draft.mcp.tool)
        : blockToolName(draft.name);

    return (
        <form
            noValidate
            aria-labelledby={titleId}
            onSubmit={(event) => {
                event.preventDefault();
                void save();
            }}
            className="grid gap-x-8 gap-y-6 min-[75rem]:grid-cols-[minmax(0,1fr)_19rem]"
        >
            <header className="flex flex-wrap items-center gap-4 border-b border-line pb-5 min-[75rem]:col-span-2">
                <BlockIcon look={saved.kind} size="lg" />
                <div className="flex min-w-0 flex-1 flex-col">
                    <span
                        className={`text-caption font-semibold tracking-[0.06em] uppercase ${http ? 'text-ok-text' : mcp ? 'text-tile-4-text' : 'text-muted-foreground'}`}
                    >
                        {http
                            ? t('block.eyebrowHttp')
                            : mcp
                              ? t('mcp.eyebrow')
                              : t('block.eyebrowScript')}
                    </span>
                    <div className="flex flex-wrap items-baseline gap-2">
                        <h1
                            id={titleId}
                            className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]"
                        >
                            {saved.name}
                        </h1>
                        <Badge>{t('block.version', { version: saved.version })}</Badge>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {headerActions}
                    {canEdit && bodyProblems.length > 0 && (
                        <p role="status" className="text-small text-err-text">
                            {t('block.fixProblems', { count: bodyProblems.length })}
                        </p>
                    )}
                    <Button type="button" variant="secondary" onClick={onCancel}>
                        {t('block.cancel')}
                    </Button>
                    {canEdit && (
                        <Button
                            type="submit"
                            disabled={bodyProblems.length > 0}
                            loading={update.isPending}
                            loadingLabel={t('block.saving')}
                        >
                            {t('block.save')}
                        </Button>
                    )}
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
                                        {t('block.reload')}
                                    </Button>
                                )}
                            </AlertDescription>
                        </Alert>
                    </div>
                )}

                <EditorSection title={t('block.about')} text={t('block.aboutText')}>
                    <Field label={t('block.name')} error={errors['name']}>
                        <Input
                            value={draft.name}
                            readOnly={readOnly}
                            autoComplete="off"
                            onChange={(event) => change('name', event.target.value)}
                        />
                    </Field>
                    <Field
                        label={t('block.whenToUse')}
                        description={t('block.whenToUseHint')}
                        error={errors['description']}
                        labelAction={
                            <HelpMeWrite
                                workspaceId={workspaceId}
                                field="blockWhen"
                                fieldLabel={t('block.whenToUse')}
                                disabled={readOnly}
                                getValue={() => draft.description}
                                getContext={() => [
                                    { label: 'Block name', value: draft.name },
                                    { label: 'Block kind', value: draft.kind },
                                    {
                                        label: 'Inputs',
                                        value: draft.inputs.map(({ name }) => name).join(', '),
                                    },
                                ]}
                                onApply={(text) => change('description', text)}
                            />
                        }
                    >
                        <textarea
                            rows={2}
                            value={draft.description}
                            readOnly={readOnly}
                            className={TEXTAREA}
                            onChange={(event) => change('description', event.target.value)}
                        />
                    </Field>
                </EditorSection>

                <EditorSection
                    title={t('block.inputs')}
                    text={
                        http
                            ? t('block.inputsHttpText')
                            : mcp
                              ? t('mcp.inputsText')
                              : t('block.inputsScriptText')
                    }
                >
                    <InputsField
                        kind={draft.kind}
                        inputs={draft.inputs}
                        onChange={(inputs) => change('inputs', inputs)}
                        readOnly={readOnly}
                        errors={errors}
                    />
                </EditorSection>

                {mcp ? (
                    <EditorSection title={t('mcp.section')} text={t('mcp.sectionText')}>
                        <McpServerFields
                            workspaceId={workspaceId}
                            mcp={draft.mcp}
                            onChange={(next) => change('mcp', next)}
                            onInputs={(inputs) => change('inputs', inputs)}
                            readOnly={readOnly}
                            errors={errors}
                        />
                    </EditorSection>
                ) : http ? (
                    <EditorSection title={t('block.request')} text={t('block.requestText')}>
                        <div className="flex flex-col gap-1.5">
                            <div className="flex flex-wrap gap-2">
                                <Select
                                    value={draft.request.method}
                                    disabled={readOnly}
                                    onValueChange={(method) =>
                                        change('request', {
                                            ...draft.request,
                                            method: HttpMethod.parse(method),
                                        })
                                    }
                                >
                                    <SelectTrigger aria-label={t('block.method')} className="w-28">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {HttpMethod.options.map((method) => (
                                            <SelectItem key={method} value={method}>
                                                {method}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                                <Input
                                    aria-label={t('block.url')}
                                    aria-invalid={errors['request.url'] ? true : undefined}
                                    value={draft.request.url}
                                    readOnly={readOnly}
                                    autoComplete="off"
                                    spellCheck={false}
                                    className="min-w-60 flex-1 font-mono"
                                    onChange={(event) =>
                                        change('request', {
                                            ...draft.request,
                                            url: event.target.value,
                                        })
                                    }
                                />
                            </div>
                            {errors['request.url'] && (
                                <p role="alert" className="text-small text-err-text">
                                    {errors['request.url']}
                                </p>
                            )}
                            {missingInputs.length > 0 && !readOnly && (
                                <div className="flex flex-wrap items-center gap-x-2 text-small text-muted-foreground">
                                    {t('block.missingInputs')}
                                    {missingInputs.map((name) => (
                                        <AddButton
                                            key={name}
                                            label={`{${name}}`}
                                            onClick={() =>
                                                change('inputs', [
                                                    ...draft.inputs,
                                                    { name, description: '', required: true },
                                                ])
                                            }
                                        />
                                    ))}
                                </div>
                            )}
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <h3 className="font-medium">{t('block.headers')}</h3>
                            <HeadersField
                                headers={draft.request.headers}
                                onChange={(headers) =>
                                    change('request', { ...draft.request, headers })
                                }
                                readOnly={readOnly}
                                errors={errors}
                            />
                        </div>
                        <div className="flex flex-wrap items-start gap-4">
                            <Field
                                label={t('block.timeLimit')}
                                error={errors['request.timeoutSeconds']}
                                className="w-32"
                            >
                                <Input
                                    inputMode="numeric"
                                    value={draft.request.timeoutSeconds}
                                    readOnly={readOnly}
                                    autoComplete="off"
                                    onChange={(event) =>
                                        change('request', {
                                            ...draft.request,
                                            timeoutSeconds: event.target.value,
                                        })
                                    }
                                />
                            </Field>
                            <Field
                                label={t('block.retries')}
                                error={errors['request.retries']}
                                className="w-24"
                            >
                                <Input
                                    inputMode="numeric"
                                    value={draft.request.retries}
                                    readOnly={readOnly}
                                    autoComplete="off"
                                    onChange={(event) =>
                                        change('request', {
                                            ...draft.request,
                                            retries: event.target.value,
                                        })
                                    }
                                />
                            </Field>
                        </div>
                        {NO_BODY.includes(draft.request.method) ? (
                            <p className="text-small text-muted-foreground">
                                {t('block.noBody', { method: draft.request.method })}
                            </p>
                        ) : (
                            <Field
                                label={t('block.body')}
                                description={t('block.bodyHint')}
                                error={
                                    errors['request.body'] ??
                                    (firstBodyProblem
                                        ? t('block.bodyInvalid', { line: firstBodyProblem.line })
                                        : undefined)
                                }
                            >
                                <TranslatedCodeEditor
                                    fieldLabel={t('block.body')}
                                    language={jsonBody ? 'json' : 'plain'}
                                    value={draft.request.body}
                                    readOnly={readOnly}
                                    tokens={BODY_TOKENS}
                                    minHeight="8rem"
                                    title={draft.name}
                                    subtitle={t('block.body')}
                                    insertables={draft.inputs.map((input) => ({
                                        insert: `{${input.name}}`,
                                        description: input.description,
                                    }))}
                                    onValueChange={(body) =>
                                        change('request', { ...draft.request, body })
                                    }
                                />
                            </Field>
                        )}
                    </EditorSection>
                ) : (
                    <EditorSection title={t('block.script')} text={t('block.scriptText')}>
                        <SegmentedControl
                            legend={t('block.language')}
                            legendHidden
                            className="self-start"
                            value={draft.script.language}
                            onValueChange={(language) =>
                                change('script', {
                                    ...draft.script,
                                    language: ScriptLanguage.parse(language),
                                })
                            }
                            options={ScriptLanguage.options.map((language) => ({
                                value: language,
                                label: t(`block.languages.${language}`),
                                disabled: readOnly && language !== draft.script.language,
                            }))}
                        />
                        {draft.script.language === 'repo-file' ? (
                            <Field
                                label={t('block.repoPath')}
                                description={t('block.repoPathHint')}
                                error={errors['script.path']}
                            >
                                <Input
                                    value={draft.script.path}
                                    readOnly={readOnly}
                                    autoComplete="off"
                                    spellCheck={false}
                                    placeholder="scripts/check-migrations.sh"
                                    className="font-mono"
                                    onChange={(event) =>
                                        change('script', {
                                            ...draft.script,
                                            path: event.target.value,
                                        })
                                    }
                                />
                            </Field>
                        ) : (
                            <Field
                                label={t('block.code')}
                                labelHidden
                                error={errors['script.code']}
                            >
                                <TranslatedCodeEditor
                                    fieldLabel={t('block.code')}
                                    language={SCRIPT_EDITOR_LANGUAGE[scriptLanguage]}
                                    value={draft.script.code}
                                    readOnly={readOnly}
                                    minHeight="16rem"
                                    maxHeight="36rem"
                                    title={draft.name}
                                    subtitle={t('block.script')}
                                    insertables={draft.inputs.map((input) => ({
                                        insert: SCRIPT_INPUT_READ[scriptLanguage](
                                            scriptInputVariable(input.name),
                                        ),
                                        label: scriptInputVariable(input.name),
                                        description: input.description,
                                    }))}
                                    outputs={outputFields}
                                    outputsText={t('block.outputsInEditor')}
                                    onValueChange={(code) =>
                                        change('script', { ...draft.script, code })
                                    }
                                />
                            </Field>
                        )}
                        <div className="flex flex-wrap items-start gap-4">
                            <Field
                                label={t('block.timeLimit')}
                                error={errors['script.timeoutSeconds']}
                                className="w-32"
                            >
                                <Input
                                    inputMode="numeric"
                                    value={draft.script.timeoutSeconds}
                                    readOnly={readOnly}
                                    autoComplete="off"
                                    onChange={(event) =>
                                        change('script', {
                                            ...draft.script,
                                            timeoutSeconds: event.target.value,
                                        })
                                    }
                                />
                            </Field>
                            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                                <span className="text-label font-medium">{t('block.runsIn')}</span>
                                <p className="flex min-h-8 items-center rounded-ctl border border-line bg-surface px-3 text-text-2">
                                    {t('block.branchFolder')}
                                </p>
                            </div>
                        </div>
                        <p className="text-small text-muted-foreground">
                            <Trans
                                t={t}
                                i18nKey="block.outputNote"
                                components={{ code: <Code /> }}
                            />
                        </p>
                    </EditorSection>
                )}

                <EditorSection
                    title={t('block.outputs')}
                    text={
                        http
                            ? t('block.outputsHttpText')
                            : mcp
                              ? t('mcp.outputsText')
                              : t('block.outputsScriptText')
                    }
                >
                    <OutputsField
                        kind={draft.kind}
                        outputs={draft.outputs}
                        onChange={(outputs) => change('outputs', outputs)}
                        readOnly={readOnly}
                        errors={errors}
                    />
                </EditorSection>

                <EditorSection title={t('block.useAs')}>
                    <Checkbox
                        checked
                        disabled
                        label={t('block.useOnMap')}
                        description={t('block.useOnMapText')}
                    />
                    <Checkbox
                        checked={draft.usableAsTool}
                        disabled={readOnly}
                        onChange={(event) => change('usableAsTool', event.target.checked)}
                        label={t('block.useAsTool')}
                        description={
                            <Trans
                                t={t}
                                i18nKey="block.useAsToolText"
                                values={{ tool: toolName }}
                                components={{ code: <Code /> }}
                            />
                        }
                    />
                </EditorSection>
            </div>

            <aside aria-label={t('block.rail')} className="flex min-w-0 flex-col gap-4">
                <BlockTestPanel
                    workspaceId={workspaceId}
                    block={settings}
                    inputs={draft.inputs}
                    outputLabel={(key) =>
                        key === 'failed'
                            ? t('block.failed')
                            : (draft.outputs.find((output) => output.key === key)?.label ?? key)
                    }
                />
                <VersionsPanel
                    workspaceId={workspaceId}
                    kind="block"
                    itemId={saved.id}
                    current={saved}
                    schema={Block}
                    canRestore={canEdit}
                    dirty={JSON.stringify(draft) !== JSON.stringify(draftOf(saved))}
                    onRestored={(next) => {
                        if (next.kind === 'subpipeline') return;
                        setSaved(next);
                        setDraft(draftOf(next));
                    }}
                />
                <RailCard title={t('block.useIt')}>
                    <dl className="flex flex-col gap-2.5 text-small">
                        <div className="flex flex-col gap-0.5">
                            <dt className="font-medium">{t('block.useItMap')}</dt>
                            <dd className="text-muted-foreground">{t('block.useItMapText')}</dd>
                        </div>
                        <div className="flex flex-col gap-0.5">
                            <dt className="font-medium">{t('block.useItTool')}</dt>
                            <dd className="text-muted-foreground">
                                {draft.usableAsTool ? (
                                    <Trans
                                        t={t}
                                        i18nKey="block.useItToolText"
                                        values={{ tool: toolName }}
                                        components={{ code: <Code /> }}
                                    />
                                ) : (
                                    t('block.useItToolOff')
                                )}
                            </dd>
                        </div>
                    </dl>
                </RailCard>
                <RailCard title={t('block.usedIn')}>
                    <div className="flex flex-col gap-3">
                        {usedInPipelines}
                        {usedBy.length > 0 ? (
                            <ul className="flex flex-col gap-2">
                                {usedBy.map((agent) => (
                                    <li key={agent.id} className="flex items-center gap-2">
                                        <Bot aria-hidden="true" className="size-4 text-warn-text" />
                                        <Link
                                            to="/agents/$agentId"
                                            params={{ agentId: agent.id }}
                                            className="text-link underline underline-offset-3"
                                        >
                                            {agent.name}
                                        </Link>
                                        <span className="text-small text-muted-foreground">
                                            {t('block.asTool')}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="text-small text-muted-foreground">
                                {usedInPipelines ? t('block.noAgentUses') : t('block.usedInEmpty')}
                            </p>
                        )}
                    </div>
                </RailCard>
                {http || mcp ? (
                    <RailCard title={t('block.secrets')}>
                        <p className="text-small text-muted-foreground">
                            <Trans
                                t={t}
                                i18nKey="block.secretsText"
                                components={{ code: <Code /> }}
                            />
                        </p>
                        {secrets.length > 0 ? (
                            <ul className="flex flex-col gap-2.5">
                                {secrets.map((name) => (
                                    <li key={name} className="flex flex-col gap-1">
                                        <span className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="font-mono text-mono-sm font-semibold">
                                                {name}
                                            </span>
                                            <SecretAvailability
                                                workspaceId={workspaceId}
                                                name={name}
                                            />
                                        </span>
                                        <code className="rounded-ctl bg-code-bg px-2 py-1 font-mono text-[0.6875rem] text-code-text [overflow-wrap:anywhere]">
                                            landed secret set {name}
                                        </code>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="text-small text-muted-foreground">
                                {t('block.noSecrets')}
                            </p>
                        )}
                    </RailCard>
                ) : (
                    <section className="flex flex-col gap-2 rounded-box border border-warn/40 bg-warn-bg px-4 py-3.5">
                        <h2 className="flex items-center gap-2 text-body font-semibold">
                            <ShieldAlert aria-hidden="true" className="size-4 text-warn-text" />
                            {t('block.whoCanChange')}
                        </h2>
                        <p className="text-small text-text-2">{t('block.whoCanChangeText')}</p>
                    </section>
                )}
            </aside>
        </form>
    );
}
