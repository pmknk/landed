import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
    InvalidPipelineBody,
    MAX_SUBPIPELINE_TOOL_SECONDS,
    UpdateBlockInput,
    blockSecretsOf,
    subPipelineProblems,
    type Agent,
    type Block,
    type BlockInput,
    type PipelineCatalog,
    type PipelineGraph,
    type SubPipelineBlock,
    type SubPipelineOutput,
} from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Badge,
    Button,
    Checkbox,
    Input,
    TooltipProvider,
} from '@landed/design-system';
import {
    BlockIcon,
    HelpMeWrite,
    blockQueries,
    subPipelineBlockCount,
    useUpdateBlock,
    type SubPipelineEditorSlotProps,
} from '@landed/web-library';
import { repositoryQueries } from '@landed/web-projects';
import {
    ApiError,
    LoadFailed,
    TranslatedMarkdownEditor,
    useAnnounce,
    useApiClient,
} from '@landed/web-shell';
import { ReactFlowProvider } from '@xyflow/react';
import { Bot, Clock, KeyRound, Plus, Workflow, X } from 'lucide-react';
import { useCallback, useId, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import { fieldNameOf, keyOf, uniqueKey } from '../model/editor-state';
import { MapEditor } from './PipelineEditor';
import { NewAgentSlotContext, type NewAgentSlot } from '../model/new-agent-slot';
import type { MapRepository } from './RepositoryFields';

const UNPROCESSABLE = 422;

export type SubPipelineEditorProps = SubPipelineEditorSlotProps & {
    /** The "New agent" dialog its agent blocks offer; the app composes it. */
    readonly newAgent?: NewAgentSlot;
};

/**
 * A flow's editor, at `/flows/$flowId`: "FLOW · N BLOCKS" and its name, then
 * the same map editor as a project's pipeline — starting at its Input node and finishing at its
 * Output nodes — with its settings beside the map while no block is selected: its inputs, its
 * outputs (each field read from a block with an `@ref`), whether agents may call it as a tool
 * and how long they wait, the worker secrets its blocks read and who uses it.
 */
export function SubPipelineEditor(props: SubPipelineEditorProps) {
    const api = useApiClient();
    const blocks = useQuery(blockQueries.list(api, props.workspaceId));
    const repositories = useQuery(repositoryQueries.list(api, props.workspaceId));
    if (blocks.data && repositories.data) {
        return (
            <NewAgentSlotContext.Provider value={props.newAgent ?? null}>
                <ReactFlowProvider>
                    <LoadedSubPipeline
                        {...props}
                        blocks={blocks.data.blocks}
                        repositories={repositories.data.repositories.map(({ key, name }) => ({
                            key,
                            name,
                        }))}
                    />
                </ReactFlowProvider>
            </NewAgentSlotContext.Provider>
        );
    }
    if (blocks.isError || repositories.isError) {
        return (
            <LoadFailed
                onRetry={() => {
                    void blocks.refetch();
                    void repositories.refetch();
                }}
            />
        );
    }
    return <div aria-busy="true" className="m-skel h-[36rem] w-full rounded-panel" />;
}

/** What is set beside the map, as typed. */
interface Settings {
    readonly name: string;
    readonly description: string;
    readonly inputs: readonly BlockInput[];
    readonly outputs: readonly SubPipelineOutput[];
    readonly usableAsTool: boolean;
    readonly toolTimeoutSeconds: string;
}

const settingsOf = (block: SubPipelineBlock): Settings => ({
    name: block.name,
    description: block.description,
    inputs: block.inputs,
    outputs: block.outputs,
    usableAsTool: block.usableAsTool,
    toolTimeoutSeconds: String(block.toolTimeoutSeconds),
});

const shapeOf = (settings: Settings, graph: PipelineGraph) => ({
    kind: 'subpipeline' as const,
    name: settings.name,
    description: settings.description,
    inputs: settings.inputs,
    outputs: settings.outputs,
    usableAsTool: settings.usableAsTool,
    toolTimeoutSeconds:
        settings.toolTimeoutSeconds.trim() === ''
            ? Number.NaN
            : Number(settings.toolTimeoutSeconds),
    graph,
});

function LoadedSubPipeline({
    workspaceId,
    block,
    agents,
    blocks,
    canEdit,
    usedInPipelines,
    headerActions,
    onCancel,
    onReload,
    repositories,
}: SubPipelineEditorProps & {
    readonly blocks: readonly Block[];
    readonly repositories: readonly MapRepository[];
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const announce = useAnnounce();
    const update = useUpdateBlock(workspaceId, block.id);
    const headingId = useId();
    const [saved, setSaved] = useState(block);
    const [settings, setSettings] = useState<Settings>(() => settingsOf(block));
    const [invalid, setInvalid] = useState(false);
    const settingsDirty = JSON.stringify(settings) !== JSON.stringify(settingsOf(saved));

    const change = (update: (current: Settings) => Settings) => {
        setSettings(update);
        setInvalid(false);
    };

    const problemsOf = useCallback(
        (graph: PipelineGraph, catalog: PipelineCatalog) =>
            subPipelineProblems(
                {
                    inputs: settings.inputs,
                    outputs: settings.outputs,
                    usableAsTool: settings.usableAsTool,
                    graph,
                },
                catalog,
                block.id,
            ),
        [settings.inputs, settings.outputs, settings.usableAsTool, block.id],
    );

    const inner = saved.graph.nodes.flatMap((node) => {
        if (node.kind !== 'block') return [];
        const one = blocks.find(({ id }) => id === node.blockId);
        return one ? [one] : [];
    });
    const secrets = [...new Set(inner.flatMap((one) => blockSecretsOf(one)))];
    const usedBy = agents.filter((agent) => agent.tools.includes(block.id));
    const holders = blocks.filter(
        (one) =>
            one.kind === 'subpipeline' &&
            one.id !== block.id &&
            one.graph.nodes.some((node) => node.kind === 'block' && node.blockId === block.id),
    );
    const inputNames = useMemo(() => settings.inputs.map(({ name }) => name), [settings.inputs]);
    const outputs = useMemo(
        () => settings.outputs.map(({ key, label }) => ({ key, label })),
        [settings.outputs],
    );

    const rail = (
        <SubPipelineRail
            workspaceId={workspaceId}
            settings={settings}
            readOnly={!canEdit}
            invalid={invalid}
            secrets={secrets}
            usedBy={usedBy}
            holders={holders}
            usedInPipelines={usedInPipelines}
            onChange={change}
        />
    );

    return (
        <TooltipProvider>
            <MapEditor
                graph={saved.graph}
                version={saved.version}
                agents={agents}
                blocks={blocks}
                repositories={repositories}
                readOnly={!canEdit}
                writeHelp={{ workspaceId }}
                repoAgentPlace={{ workspaceId, repositoryKeys: null }}
                onReload={onReload}
                saving={update.isPending}
                labelledBy={headingId}
                problemsOf={problemsOf}
                subPipeline={{ inputNames, outputs, rail, settingsDirty, flowId: block.id }}
                persist={(graph, version, done) => {
                    const parsed = UpdateBlockInput.safeParse({
                        ...shapeOf(settings, graph),
                        version,
                    });
                    if (!parsed.success) {
                        setInvalid(true);
                        done.failed(null, []);
                        return;
                    }
                    update.mutate(parsed.data, {
                        onSuccess: (next) => {
                            if (next.kind !== 'subpipeline') return;
                            setSaved(next);
                            setSettings(settingsOf(next));
                            done.saved(next.version);
                            announce(t('sub.saved'), { snackbar: 'ok' });
                        },
                        onError: (error) => {
                            const body =
                                error instanceof ApiError && error.status === UNPROCESSABLE
                                    ? InvalidPipelineBody.omit({ code: true }).safeParse(error.body)
                                    : null;
                            if (
                                error instanceof ApiError &&
                                error.status === UNPROCESSABLE &&
                                !body?.success
                            ) {
                                setInvalid(true);
                            }
                            done.failed(error, body?.success ? body.data.problems : null);
                        },
                    });
                }}
                header={({ dirty, onSave }) => (
                    <header className="flex flex-wrap items-center gap-4">
                        <BlockIcon look="subpipeline" size="lg" />
                        <div className="flex min-w-0 flex-1 flex-col">
                            <span className="text-caption font-semibold tracking-[0.06em] text-tile-1-text uppercase">
                                {t('sub.eyebrow', { count: subPipelineBlockCount(saved) })}
                            </span>
                            <div className="flex flex-wrap items-baseline gap-2">
                                <h1
                                    id={headingId}
                                    className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]"
                                >
                                    {saved.name}
                                </h1>
                                <Badge>{t('sub.version', { version: saved.version })}</Badge>
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            {canEdit && (
                                <span
                                    aria-live="polite"
                                    className="text-small text-muted-foreground"
                                >
                                    {dirty ? t('unsaved') : ''}
                                </span>
                            )}
                            {headerActions}
                            <Button type="button" variant="secondary" onClick={onCancel}>
                                {t('sub.cancel')}
                            </Button>
                            {canEdit && (
                                <Button
                                    type="button"
                                    loading={update.isPending}
                                    loadingLabel={t('sub.saving')}
                                    onClick={onSave}
                                >
                                    {t('sub.save')}
                                </Button>
                            )}
                        </div>
                    </header>
                )}
            />
        </TooltipProvider>
    );
}

const SECTION = 'flex flex-col gap-2 border-b border-line pb-5 last:border-b-0 last:pb-0';
const HEADING = 'text-[0.875rem] font-semibold';
const ADD_LINK =
    'inline-flex items-center gap-1 self-start text-[0.8125rem] font-medium text-link hover:underline focus-visible:shadow-focus focus-visible:outline-none';

/** The sub-pipeline's settings, beside its map. */
function SubPipelineRail({
    workspaceId,
    settings,
    readOnly,
    invalid,
    secrets,
    usedBy,
    holders,
    usedInPipelines,
    onChange,
}: {
    readonly workspaceId: string;
    readonly settings: Settings;
    readonly readOnly: boolean;
    readonly invalid: boolean;
    readonly secrets: readonly string[];
    readonly usedBy: readonly Agent[];
    /** The flows whose maps hold it. */
    readonly holders: readonly Block[];
    readonly usedInPipelines?: ReactNode;
    readonly onChange: (update: (current: Settings) => Settings) => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const nameId = useId();
    const whenId = useId();
    const limitId = useId();
    const limitHintId = useId();

    const setInputs = (inputs: readonly BlockInput[]) =>
        onChange((current) => ({ ...current, inputs }));
    const setOutputs = (outputs: readonly SubPipelineOutput[]) =>
        onChange((current) => ({ ...current, outputs }));

    return (
        <>
            {invalid && (
                <Alert variant="err" role="alert">
                    <AlertDescription>{t('sub.invalid')}</AlertDescription>
                </Alert>
            )}
            <section className={SECTION}>
                <label htmlFor={nameId} className={HEADING}>
                    {t('sub.name')}
                </label>
                <Input
                    id={nameId}
                    inputSize="sm"
                    value={settings.name}
                    maxLength={60}
                    readOnly={readOnly}
                    onChange={(event) =>
                        onChange((current) => ({ ...current, name: event.target.value }))
                    }
                />
            </section>

            <section className={SECTION} aria-labelledby={`${nameId}-input`}>
                <div>
                    <h2 id={`${nameId}-input`} className={HEADING}>
                        {t('sub.input')}
                    </h2>
                    <p className="text-muted-foreground">{t('sub.inputText')}</p>
                </div>
                <ul className="flex flex-col gap-1.5">
                    {settings.inputs.map((input, index) => (
                        <li key={index} className="flex items-center gap-1.5">
                            <Input
                                inputSize="sm"
                                aria-label={t('sub.inputName', { index: index + 1 })}
                                value={input.name}
                                readOnly={readOnly}
                                className="font-mono"
                                onChange={(event) =>
                                    setInputs(
                                        settings.inputs.map((one, at) =>
                                            at === index
                                                ? { ...one, name: fieldNameOf(event.target.value) }
                                                : one,
                                        ),
                                    )
                                }
                            />
                            <Checkbox
                                label={t('sub.required')}
                                checked={input.required}
                                disabled={readOnly}
                                onChange={(event) =>
                                    setInputs(
                                        settings.inputs.map((one, at) =>
                                            at === index
                                                ? { ...one, required: event.target.checked }
                                                : one,
                                        ),
                                    )
                                }
                            />
                            {!readOnly && (
                                <RemoveButton
                                    label={t('sub.removeInput', { name: input.name })}
                                    onClick={() =>
                                        setInputs(settings.inputs.filter((_, at) => at !== index))
                                    }
                                />
                            )}
                        </li>
                    ))}
                </ul>
                {!readOnly && (
                    <button
                        type="button"
                        className={ADD_LINK}
                        onClick={() =>
                            setInputs([
                                ...settings.inputs,
                                {
                                    name: uniqueKey(
                                        'input',
                                        new Set(settings.inputs.map(({ name }) => name)),
                                    ),
                                    description: '',
                                    required: true,
                                },
                            ])
                        }
                    >
                        <Plus aria-hidden="true" className="size-3.5" />
                        {t('sub.addInput')}
                    </button>
                )}
            </section>

            <section className={SECTION} aria-labelledby={`${nameId}-outputs`}>
                <div>
                    <h2 id={`${nameId}-outputs`} className={HEADING}>
                        {t('sub.outputs')}
                    </h2>
                    <p className="text-muted-foreground">{t('sub.outputsText')}</p>
                </div>
                {settings.outputs.map((output, index) => (
                    <OutputCard
                        key={index}
                        output={output}
                        readOnly={readOnly}
                        removable={settings.outputs.length > 1}
                        onChange={(next) =>
                            setOutputs(
                                settings.outputs.map((one, at) => (at === index ? next : one)),
                            )
                        }
                        onRemove={() =>
                            setOutputs(settings.outputs.filter((_, at) => at !== index))
                        }
                    />
                ))}
                {!readOnly && (
                    <button
                        type="button"
                        className={ADD_LINK}
                        onClick={() => {
                            const label = t('sub.newOutput');
                            setOutputs([
                                ...settings.outputs,
                                {
                                    key: uniqueKey(
                                        keyOf(label),
                                        new Set(settings.outputs.map(({ key }) => key)),
                                    ),
                                    label,
                                    fields: [],
                                },
                            ]);
                        }}
                    >
                        <Plus aria-hidden="true" className="size-3.5" />
                        {t('sub.addOutput')}
                    </button>
                )}
                <p className="text-muted-foreground">{t('sub.failedText')}</p>
            </section>

            <section className={SECTION} aria-labelledby={`${nameId}-use`}>
                <h2 id={`${nameId}-use`} className={HEADING}>
                    {t('sub.useAs')}
                </h2>
                <Checkbox label={t('sub.useOnMap')} checked disabled />
                <Checkbox
                    label={t('sub.useAsTool')}
                    description={t('sub.useAsToolText')}
                    checked={settings.usableAsTool}
                    disabled={readOnly}
                    onChange={(event) =>
                        onChange((current) => ({
                            ...current,
                            usableAsTool: event.target.checked,
                        }))
                    }
                />
                <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <label htmlFor={whenId} className="font-medium">
                        {t('sub.when')}
                    </label>
                    <HelpMeWrite
                        workspaceId={workspaceId}
                        field="flowDescription"
                        fieldLabel={t('sub.when')}
                        disabled={readOnly}
                        getValue={() => settings.description}
                        getContext={() => [
                            { label: 'Flow name', value: settings.name },
                            {
                                label: 'Outputs',
                                value: settings.outputs.map(({ label }) => label).join(', '),
                            },
                        ]}
                        onApply={(text) =>
                            onChange((current) => ({ ...current, description: text }))
                        }
                    />
                </div>
                <TranslatedMarkdownEditor
                    id={whenId}
                    kind="flow-description"
                    fieldLabel={t('sub.when')}
                    rows={3}
                    value={settings.description}
                    readOnly={readOnly}
                    onValueChange={(text) =>
                        onChange((current) => ({ ...current, description: text }))
                    }
                />
                {settings.usableAsTool && (
                    <div className="flex flex-col gap-1.5 rounded-box bg-surface p-3">
                        <p id={limitHintId} className="flex items-start gap-1.5 text-text-2">
                            <Clock aria-hidden="true" className="mt-0.5 size-3.5 flex-none" />
                            {t('sub.waits')}
                        </p>
                        <div className="flex items-center gap-2">
                            <label htmlFor={limitId}>{t('sub.timeLimit')}</label>
                            <Input
                                id={limitId}
                                inputSize="sm"
                                inputMode="numeric"
                                aria-describedby={limitHintId}
                                className="w-20"
                                value={settings.toolTimeoutSeconds}
                                readOnly={readOnly}
                                max={MAX_SUBPIPELINE_TOOL_SECONDS}
                                onChange={(event) =>
                                    onChange((current) => ({
                                        ...current,
                                        toolTimeoutSeconds: event.target.value.replace(/\D/g, ''),
                                    }))
                                }
                            />
                            <span className="text-muted-foreground">{t('sub.seconds')}</span>
                        </div>
                    </div>
                )}
            </section>

            <section className={SECTION} aria-labelledby={`${nameId}-secrets`}>
                <div>
                    <h2 id={`${nameId}-secrets`} className={HEADING}>
                        {t('sub.secrets')}
                    </h2>
                    <p className="text-muted-foreground">{t('sub.secretsText')}</p>
                </div>
                {secrets.length > 0 ? (
                    <ul className="flex flex-col gap-1">
                        {secrets.map((secret) => (
                            <li key={secret} className="flex items-center gap-1.5 font-mono">
                                <KeyRound
                                    aria-hidden="true"
                                    className="size-3.5 text-muted-foreground"
                                />
                                {secret}
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="text-muted-foreground">{t('sub.noSecrets')}</p>
                )}
            </section>

            <section className={SECTION} aria-labelledby={`${nameId}-used`}>
                <h2 id={`${nameId}-used`} className={HEADING}>
                    {t('sub.usedBy')}
                </h2>
                {usedBy.length > 0 && (
                    <ul className="flex flex-col gap-1">
                        {usedBy.map((agent) => (
                            <li key={agent.id} className="flex items-center gap-1.5">
                                <Bot aria-hidden="true" className="size-3.5 text-info-text" />
                                <Link
                                    to="/agents/$agentId"
                                    params={{ agentId: agent.id }}
                                    className="flex-1 text-link underline underline-offset-3"
                                >
                                    {agent.name}
                                </Link>
                                <span className="text-muted-foreground">{t('sub.asTool')}</span>
                            </li>
                        ))}
                    </ul>
                )}
                {usedInPipelines}
                {holders.length > 0 && (
                    <div className="flex flex-col gap-1">
                        <h3 className="text-small font-semibold text-text-2">
                            {t('sub.usedInFlows')}
                        </h3>
                        <ul className="flex flex-col gap-1">
                            {holders.map((holder) => (
                                <li key={holder.id} className="flex items-center gap-1.5">
                                    <Workflow
                                        aria-hidden="true"
                                        className="size-3.5 text-muted-foreground"
                                    />
                                    <Link
                                        to="/flows/$flowId"
                                        params={{ flowId: holder.id }}
                                        className="text-link underline underline-offset-3"
                                    >
                                        {holder.name}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
                {usedBy.length === 0 && !usedInPipelines && holders.length === 0 && (
                    <p className="text-muted-foreground">{t('sub.usedByEmpty')}</p>
                )}
            </section>
        </>
    );
}

/** One output: its label, then each field's name and the `@ref` it is read from. */
function OutputCard({
    output,
    readOnly,
    removable,
    onChange,
    onRemove,
}: {
    readonly output: SubPipelineOutput;
    readonly readOnly: boolean;
    readonly removable: boolean;
    readonly onChange: (output: SubPipelineOutput) => void;
    readonly onRemove: () => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const setField = (index: number, field: { name: string; source: string }) =>
        onChange({
            ...output,
            fields: output.fields.map((one, at) => (at === index ? field : one)),
        });
    return (
        <div className="flex flex-col gap-2 rounded-box border border-line p-3">
            <div className="flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2 flex-none rounded-full bg-ok" />
                <Input
                    inputSize="sm"
                    aria-label={t('sub.outputLabel', { key: output.key })}
                    value={output.label}
                    maxLength={40}
                    readOnly={readOnly}
                    className="font-semibold"
                    onChange={(event) => onChange({ ...output, label: event.target.value })}
                />
                {!readOnly && removable && (
                    <RemoveButton
                        label={t('sub.removeOutput', { name: output.label })}
                        onClick={onRemove}
                    />
                )}
            </div>
            {output.fields.length === 0 && (
                <p className="text-small text-muted-foreground">{t('sub.noData')}</p>
            )}
            {output.fields.map((field, index) => (
                <div key={index} className="flex items-center gap-1.5">
                    <Input
                        inputSize="sm"
                        aria-label={t('sub.fieldName', { index: index + 1, output: output.label })}
                        value={field.name}
                        readOnly={readOnly}
                        className="w-24 flex-none font-mono"
                        onChange={(event) =>
                            setField(index, { ...field, name: fieldNameOf(event.target.value) })
                        }
                    />
                    <Input
                        inputSize="sm"
                        aria-label={t('sub.fieldSource', { name: field.name })}
                        placeholder="@Get issue.summary"
                        value={field.source}
                        readOnly={readOnly}
                        spellCheck={false}
                        className="font-mono"
                        onChange={(event) =>
                            setField(index, { ...field, source: event.target.value })
                        }
                    />
                    {!readOnly && (
                        <RemoveButton
                            label={t('sub.removeField', { name: field.name })}
                            onClick={() =>
                                onChange({
                                    ...output,
                                    fields: output.fields.filter((_, at) => at !== index),
                                })
                            }
                        />
                    )}
                </div>
            ))}
            {!readOnly && (
                <button
                    type="button"
                    className={ADD_LINK}
                    onClick={() =>
                        onChange({
                            ...output,
                            fields: [
                                ...output.fields,
                                {
                                    name: uniqueKey(
                                        'field',
                                        new Set(output.fields.map(({ name }) => name)),
                                    ),
                                    source: '',
                                },
                            ],
                        })
                    }
                >
                    <Plus aria-hidden="true" className="size-3.5" />
                    {t('sub.addField')}
                </button>
            )}
        </div>
    );
}

function RemoveButton({
    label,
    onClick,
}: {
    readonly label: string;
    readonly onClick: () => void;
}) {
    return (
        <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={label}
            className="size-7 flex-none p-0 text-muted-foreground"
            onClick={onClick}
        >
            <X aria-hidden="true" />
        </Button>
    );
}
