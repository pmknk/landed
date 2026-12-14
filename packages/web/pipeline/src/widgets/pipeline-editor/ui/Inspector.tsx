import { TranslatedMarkdownEditor } from '@landed/web-shell';
import { Link } from '@tanstack/react-router';
import {
    MAX_PIPELINE_LIST_LENGTH,
    PipelineNodeKind,
    nodeTitle,
    refTo,
    upstreamOf,
    type Agent,
    type AgentNode,
    type Block,
    type ConditionBranch,
    type NodeOutput,
    type PipelineGraph,
    type PipelineNode,
    type PipelineOutput,
    type ReturnMode,
} from '@landed/contracts';
import {
    CodeEditor,
    Button,
    Checkbox,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
    Field,
    Label,
    Input,
    Select,
    SelectContent,
    SelectItem,
    SelectGroup,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import {
    BlockIcon,
    ChecksField,
    HelpMeWrite,
    MilestonesField,
    RulesField,
} from '@landed/web-library';
import { CircleAlert, Plus, UserRound, X } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NODE_LOOK } from '../../../shared/config/node-look';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import { keyOf, uniqueKey } from '../model/editor-state';
import { useNewAgentSlot } from '../model/new-agent-slot';
import {
    RepoAgentGroups,
    repoAgentOfValue,
    repoAgentValue,
    type RepoAgentPlace,
} from './RepoAgentGroups';
import {
    MachineAgentGroups,
    MachineAgentWhere,
    machineAgentOfValue,
    machineAgentValue,
    PickerSection,
} from './MachineAgentGroups';
import { useNodeLabel } from '../model/useNodeLabel';
import { lookOf } from './MapNode';
import { AgentMemorySection } from './AgentMemorySection';
import { AgentSplitSection } from './AgentSplitSection';
import { AgentUpdateTicketSection } from './AgentUpdateTicketSection';
import { AgentTestsSection } from './AgentTestsSection';
import { OutputsSection } from './OutputsSection';
import { PushSettings } from './PushSettings';
import { NodeReposField, RunInField, type MapRepository } from './RepositoryFields';
import type { InspectorField, InspectorProblem } from '../model/problem-fields';
import { FieldProblem } from './FieldProblem';
import { WaitSettings, type WaitChange, type WaitHookPlace } from './WaitSettings';

/** An expression's references, e.g. `@Write code.files`, highlighted in the field. */
const EXPRESSION_REFS = /@[^@.\s][^@.\r\n]*?\.[a-z][A-Za-z0-9_]*/g;

/** The agent picker's "New agent…" item: it opens the dialog and picks nothing itself. */
const NEW_AGENT_VALUE = '__new-agent__';

export interface InspectorProps {
    readonly node: PipelineNode;
    /** The block's problems, each shown by its field (or at the top when it has none here). */
    readonly problems?: readonly InspectorProblem[];
    readonly graph: PipelineGraph;
    readonly agents: readonly Agent[];
    readonly blocks: readonly Block[];
    readonly outputs: readonly NodeOutput[];
    /** Any block's outputs, for the upstream fields an agent may read. */
    readonly outputsOf: (node: PipelineNode) => NodeOutput[];
    readonly loops: ReadonlySet<string>;
    readonly readOnly: boolean;
    /** On a sub-pipeline's map: its outputs, which an Output node finishes with. */
    readonly subOutputs?: readonly { readonly key: string; readonly label: string }[];
    readonly onChange: (update: (node: PipelineNode) => PipelineNode) => void;
    readonly onOutputs: (
        outputs: readonly PipelineOutput[],
        renamed?: ReadonlyMap<string, string>,
    ) => void;
    readonly onWire: (output: string, target: string | null) => void;
    readonly onLoopMax: (edgeId: string, maxLoops: number | null) => void;
    readonly onReturnMode: (edgeId: string, returnMode: ReturnMode) => void;
    readonly onRemove: () => void;
    readonly onClose: () => void;
    /** The flows a flow block may hold: every flow but the map's own. */
    readonly flows: readonly Block[];
    /** Puts a flow in the selected flow block. */
    readonly onPickFlow: (flow: Block) => void;
    /** A condition's branches; `renamed` carries a renamed branch's wire. */
    readonly onBranches: (
        branches: readonly ConditionBranch[],
        renamed?: ReadonlyMap<string, string>,
    ) => void;
    /** The workspace's repositories, for the blocks that pick theirs. */
    readonly repositories: readonly MapRepository[];
    /** Where "Help me write" runs: the workspace, and the project's worker first. */
    readonly writeHelp?: WriteHelpPlace;
    /** Where a Wait block's webhook is made: the map's project; undefined on a flow's map. */
    readonly waitHooks?: WaitHookPlace;
    /** Changes a Wait block, keeping the wires of the outputs it still has. */
    readonly onWait?: WaitChange;
    /** Where an agent block's repository agents come from; without it none are offered. */
    readonly repoAgentPlace?: RepoAgentPlace;
}

/** Where "Help me write" on a map's text fields runs. */
export interface WriteHelpPlace {
    readonly workspaceId: string;
    readonly preferredWorkerId?: string | null;
}

/**
 * The selected block's settings, beside the map: its title and what its kind needs (an agent's
 * agent, task, inputs and tools; a person's role and question; a library block's inputs; a
 * condition's expression), then its outputs and where each goes; at the bottom "Edit block"
 * (or "Edit agent") and Remove. A Member reads it all, read-only.
 */
export function Inspector(props: InspectorProps) {
    const { node, graph, blocks, readOnly, onChange, onRemove, onClose } = props;
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const outputLabels = new Map((props.subOutputs ?? []).map(({ key, label }) => [key, label]));
    const labelOf = useNodeLabel(graph, outputLabels);
    const headingId = useId();
    const outputId = useId();
    const block =
        node.kind === PipelineNodeKind.enum.block
            ? blocks.find(({ id }) => id === node.blockId)
            : undefined;
    const outputsShown =
        node.kind !== PipelineNodeKind.enum.done && node.kind !== PipelineNodeKind.enum.output;
    const inline = new Set<InspectorField>([
        ...('title' in node ? (['title'] as const) : []),
        ...(node.kind === PipelineNodeKind.enum.agent
            ? (['agent', 'instructions', 'inputs'] as const)
            : []),
        ...(outputsShown ? (['outputs'] as const) : []),
    ]);
    const elsewhere = (props.problems ?? []).filter(({ field }) => !inline.has(field));
    const look = NODE_LOOK[lookOf(node, block?.kind)];
    const Icon = look.icon;
    const isFlow =
        node.kind === PipelineNodeKind.enum.block &&
        (node.blockId === null || block?.kind === 'subpipeline');
    const kindLabel =
        node.kind === PipelineNodeKind.enum.block
            ? t(`inspector.kind.${isFlow ? 'subpipeline' : (block?.kind ?? 'block')}`)
            : node.kind === PipelineNodeKind.enum.agent && node.repoAgent !== null
              ? t('map.repoAgentEyebrow', { repository: node.repoAgent.repoKey })
              : node.kind === PipelineNodeKind.enum.agent && node.machineAgent !== null
                ? t('map.machineAgentEyebrow', { name: node.machineAgent.name })
                : t(`inspector.kind.${node.kind}`);

    return (
        <aside
            aria-labelledby={headingId}
            className="relative flex min-h-0 flex-col gap-4 overflow-y-auto lg:flex-1 border-t border-line p-4 text-[0.8125rem] lg:border-t-0 lg:border-l"
        >
            <div className="flex items-center gap-2.5">
                <span
                    aria-hidden="true"
                    className={`inline-flex size-9 flex-none items-center justify-center rounded-[10px] ${look.tile}`}
                >
                    <Icon className="size-[1.125rem]" strokeWidth={1.8} />
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                    <span
                        className={`text-[0.625rem] leading-3.5 font-semibold tracking-[0.06em] uppercase ${look.eyebrow}`}
                    >
                        {kindLabel}
                    </span>
                    <h3 id={headingId} className="truncate text-[0.9375rem] font-semibold">
                        {labelOf(node)}
                    </h3>
                </div>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={t('inspector.close')}
                    className="size-7 p-0 text-muted-foreground"
                    onClick={onClose}
                >
                    <X aria-hidden="true" />
                </Button>
            </div>

            {elsewhere.length > 0 && (
                <div
                    role="alert"
                    className="flex flex-col gap-1 rounded-box border border-err-line bg-err-bg px-3 py-2 text-small text-err-text"
                >
                    {elsewhere.map((problem, index) => (
                        <p key={index} className="flex items-start gap-1.5">
                            <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                            {problem.message}
                        </p>
                    ))}
                </div>
            )}

            {'title' in node && (
                <Field label={t('inspector.title')} error={errorOf(props.problems, 'title')}>
                    <Input
                        inputSize="sm"
                        value={node.title}
                        maxLength={60}
                        readOnly={readOnly}
                        onChange={(event) => {
                            const title = event.target.value.replace(/[@.]/g, '');
                            onChange((one) => ('title' in one ? { ...one, title } : one));
                        }}
                    />
                </Field>
            )}

            {node.kind === PipelineNodeKind.enum.agent && <AgentSettings {...props} node={node} />}
            {node.kind === PipelineNodeKind.enum.person && (
                <>
                    <Field label={t('inspector.who')} description={t('inspector.whoText')}>
                        <Input
                            inputSize="sm"
                            value={node.who}
                            maxLength={40}
                            placeholder={t('inspector.whoPlaceholder')}
                            readOnly={readOnly}
                            onChange={(event) =>
                                onChange((one) =>
                                    one.kind === PipelineNodeKind.enum.person
                                        ? { ...one, who: event.target.value }
                                        : one,
                                )
                            }
                        />
                    </Field>
                    <Field
                        label={t('inspector.question')}
                        description={t('inspector.refsText')}
                        labelAction={
                            props.writeHelp && (
                                <HelpMeWrite
                                    workspaceId={props.writeHelp.workspaceId}
                                    preferredWorkerId={props.writeHelp.preferredWorkerId ?? null}
                                    field="personQuestion"
                                    fieldLabel={t('inspector.question')}
                                    disabled={readOnly}
                                    getValue={() => node.question}
                                    getContext={() => [
                                        { label: 'Block title', value: node.title },
                                        { label: 'Asked of', value: node.who },
                                        {
                                            label: 'Answers (outputs)',
                                            value: props.outputs
                                                .map(({ label }) => label)
                                                .join(', '),
                                        },
                                    ]}
                                    onApply={(text) =>
                                        onChange((one) =>
                                            one.kind === PipelineNodeKind.enum.person
                                                ? { ...one, question: text }
                                                : one,
                                        )
                                    }
                                />
                            )
                        }
                    >
                        <TranslatedMarkdownEditor
                            kind="person-question"
                            fieldLabel={t('inspector.question')}
                            rows={4}
                            value={node.question}
                            readOnly={readOnly}
                            onValueChange={(text) =>
                                onChange((one) =>
                                    one.kind === PipelineNodeKind.enum.person
                                        ? { ...one, question: text }
                                        : one,
                                )
                            }
                        />
                    </Field>
                </>
            )}
            {node.kind === PipelineNodeKind.enum.block && isFlow && (
                <FlowPicker
                    value={node.blockId}
                    flows={props.flows}
                    readOnly={readOnly}
                    onPick={props.onPickFlow}
                />
            )}
            {node.kind === PipelineNodeKind.enum.block && node.blockId !== null && (
                <LibraryBlockSettings
                    node={node}
                    block={block}
                    repositories={props.repositories}
                    readOnly={readOnly}
                    onChange={onChange}
                />
            )}
            {node.kind === PipelineNodeKind.enum.condition && node.branches.length === 0 && (
                <Field
                    label={t('inspector.expression')}
                    description={t('inspector.expressionText')}
                >
                    <CodeEditor
                        singleLine
                        language="plain"
                        tokens={EXPRESSION_REFS}
                        value={node.expression}
                        readOnly={readOnly}
                        placeholder="@Write code.files > 20"
                        onValueChange={(expression) =>
                            onChange((one) =>
                                one.kind === PipelineNodeKind.enum.condition
                                    ? { ...one, expression: expression.slice(0, 500) }
                                    : one,
                            )
                        }
                    />
                </Field>
            )}
            {node.kind === PipelineNodeKind.enum.condition && (
                <BranchesField
                    branches={node.branches}
                    readOnly={readOnly}
                    onBranches={props.onBranches}
                />
            )}
            {node.kind === PipelineNodeKind.enum.push && (
                <PushSettings
                    node={node}
                    repositories={props.repositories}
                    readOnly={readOnly}
                    onChange={(update) =>
                        onChange((one) =>
                            one.kind === PipelineNodeKind.enum.push ? update(one) : one,
                        )
                    }
                />
            )}
            {node.kind === PipelineNodeKind.enum.wait && props.onWait && (
                <WaitSettings
                    node={node}
                    graph={graph}
                    readOnly={readOnly}
                    place={props.waitHooks}
                    onWait={props.onWait}
                />
            )}
            {node.kind === PipelineNodeKind.enum.done && (
                <p className="text-muted-foreground">{t('inspector.doneText')}</p>
            )}

            {node.kind === PipelineNodeKind.enum.input && (
                <p className="text-muted-foreground">{t('inspector.inputText')}</p>
            )}
            {node.kind === PipelineNodeKind.enum.output && (
                <>
                    <p className="text-muted-foreground">{t('inspector.outputText')}</p>
                    <div className="flex items-center gap-2">
                        <label htmlFor={outputId} className="w-14 flex-none text-muted-foreground">
                            {t('inspector.output')}
                        </label>
                        <Select
                            value={node.output}
                            disabled={readOnly}
                            onValueChange={(output) =>
                                onChange((one) =>
                                    one.kind === PipelineNodeKind.enum.output
                                        ? { ...one, output }
                                        : one,
                                )
                            }
                        >
                            <SelectTrigger id={outputId} inputSize="sm">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {(props.subOutputs ?? []).map((one) => (
                                    <SelectItem key={one.key} value={one.key}>
                                        {one.label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                </>
            )}

            {node.kind !== PipelineNodeKind.enum.done &&
                node.kind !== PipelineNodeKind.enum.output && (
                    <OutputsSection
                        node={node}
                        graph={graph}
                        outputs={props.outputs}
                        loops={props.loops}
                        readOnly={readOnly}
                        onWire={props.onWire}
                        onLoopMax={props.onLoopMax}
                        onReturnMode={props.onReturnMode}
                        onOutputs={props.onOutputs}
                        problems={(props.problems ?? []).filter(({ field }) => field === 'outputs')}
                    />
                )}
            {node.kind === PipelineNodeKind.enum.agent && (
                <p className="text-small text-muted-foreground">{t('inspector.toolNote')}</p>
            )}

            <div className="mt-auto flex flex-wrap gap-2 pt-2">
                {node.kind === PipelineNodeKind.enum.block && block && isFlow && (
                    <Button asChild variant="secondary">
                        <Link to="/flows/$flowId" params={{ flowId: block.id }}>
                            {t('inspector.editFlow')}
                        </Link>
                    </Button>
                )}
                {node.kind === PipelineNodeKind.enum.block && block && !isFlow && (
                    <Button asChild variant="secondary">
                        <Link to="/blocks/$blockId" params={{ blockId: block.id }}>
                            {t('inspector.editBlock')}
                        </Link>
                    </Button>
                )}
                {node.kind === PipelineNodeKind.enum.agent && node.agentId && (
                    <Button asChild variant="secondary">
                        <Link to="/agents/$agentId" params={{ agentId: node.agentId }}>
                            {t('inspector.editAgent')}
                        </Link>
                    </Button>
                )}
                {!readOnly &&
                    node.kind !== PipelineNodeKind.enum.start &&
                    node.kind !== PipelineNodeKind.enum.input && (
                        <Button
                            type="button"
                            variant="secondary"
                            className="border-err-line text-err-text"
                            onClick={onRemove}
                        >
                            {t('inspector.remove')}
                        </Button>
                    )}
            </div>
        </aside>
    );
}

/** An agent block: its agent, task, inputs and what it can call. */
function AgentSettings({
    node,
    graph,
    agents,
    blocks,
    outputs,
    outputsOf,
    readOnly,
    onChange,
    repositories,
    writeHelp,
    problems,
    repoAgentPlace,
    waitHooks,
    onWire,
    onLoopMax,
}: InspectorProps & { readonly node: AgentNode }) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const agentId = useId();
    const change = (update: (agent: AgentNode) => AgentNode) =>
        onChange((one) => (one.kind === PipelineNodeKind.enum.agent ? update(one) : one));
    const agent = agents.find(({ id }) => id === node.agentId);
    const agentError = errorOf(problems, 'agent');
    const agentErrorId = useId();
    const newAgent = useNewAgentSlot();
    const canCreate = newAgent !== null && !readOnly;
    const [creating, setCreating] = useState(false);
    return (
        <>
            <div className="grid gap-1.5">
                <Label htmlFor={agentId}>{t('inspector.agent')}</Label>
                <div className="flex items-center gap-1.5">
                    <Select
                        value={
                            node.repoAgent !== null
                                ? repoAgentValue(node.repoAgent)
                                : node.machineAgent !== null
                                  ? machineAgentValue(node.machineAgent)
                                  : (node.agentId ?? undefined)
                        }
                        disabled={readOnly}
                        onValueChange={(value) => {
                            if (value === NEW_AGENT_VALUE) {
                                setCreating(true);
                                return;
                            }
                            const repoAgent = repoAgentOfValue(value);
                            const machineAgent = machineAgentOfValue(value);
                            change((one) =>
                                repoAgent !== null
                                    ? { ...one, agentId: null, repoAgent, machineAgent: null }
                                    : machineAgent !== null
                                      ? { ...one, agentId: null, repoAgent: null, machineAgent }
                                      : {
                                            ...one,
                                            agentId: value,
                                            repoAgent: null,
                                            machineAgent: null,
                                        },
                            );
                        }}
                    >
                        <SelectTrigger
                            id={agentId}
                            inputSize="sm"
                            className="min-w-0 flex-1 [&>span]:truncate"
                            // Red only for an agent that is gone; an empty pick is shown on the map.
                            aria-invalid={
                                (node.repoAgent === null &&
                                    node.machineAgent === null &&
                                    node.agentId !== null &&
                                    agent === undefined) ||
                                agentError !== undefined
                            }
                            aria-describedby={agentError ? agentErrorId : undefined}
                        >
                            <SelectValue placeholder={t('map.pickAgent')}>
                                {node.repoAgent !== null
                                    ? t('inspector.repoAgentValue', {
                                          name: node.repoAgent.name,
                                          repository: node.repoAgent.repoKey,
                                      })
                                    : node.machineAgent !== null
                                      ? t('inspector.machineAgentValue', {
                                            name: node.machineAgent.name,
                                        })
                                      : undefined}
                            </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectGroup>
                                <PickerSection label={t('inspector.landedAgentsGroup')} />
                                {agents.map((one) => (
                                    <SelectItem key={one.id} value={one.id}>
                                        {t('inspector.agentOption', {
                                            name: one.name,
                                            model: t(`model.${one.model}`),
                                        })}
                                    </SelectItem>
                                ))}
                            </SelectGroup>
                            {repoAgentPlace && (
                                <>
                                    <SelectSeparator />
                                    <SelectGroup>
                                        <PickerSection label={t('inspector.repoAgentsSection')} />
                                    </SelectGroup>
                                    <RepoAgentGroups
                                        place={repoAgentPlace}
                                        current={node.repoAgent}
                                        separated={false}
                                    />
                                    <MachineAgentGroups
                                        workspaceId={repoAgentPlace.workspaceId}
                                        current={node.machineAgent}
                                    />
                                </>
                            )}
                            {canCreate && (
                                <>
                                    {(agents.length > 0 || repoAgentPlace) && <SelectSeparator />}
                                    <SelectItem value={NEW_AGENT_VALUE} className="text-link">
                                        {t('inspector.newAgentItem')}
                                    </SelectItem>
                                </>
                            )}
                        </SelectContent>
                    </Select>
                    {canCreate && (
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            aria-label={t('inspector.newAgent')}
                            title={t('inspector.newAgent')}
                            className="size-8 flex-none p-0"
                            onClick={() => setCreating(true)}
                        >
                            <Plus aria-hidden="true" className="size-4" />
                        </Button>
                    )}
                </div>
                {agentError && <FieldProblem id={agentErrorId} message={agentError} />}
                {node.repoAgent !== null && (
                    <p className="text-small text-muted-foreground">
                        {t('inspector.repoAgentNote', {
                            path: `${node.repoAgent.repoKey}/.claude/agents/${node.repoAgent.name}.md`,
                        })}
                    </p>
                )}
                {node.machineAgent !== null && (
                    <>
                        {repoAgentPlace && (
                            <MachineAgentWhere
                                workspaceId={repoAgentPlace.workspaceId}
                                agent={node.machineAgent}
                            />
                        )}
                        <p className="text-small text-muted-foreground">
                            {t('inspector.machineAgentNote', {
                                path: `~/.claude/agents/${node.machineAgent.name}.md`,
                            })}
                        </p>
                    </>
                )}
            </div>
            {canCreate &&
                newAgent({
                    open: creating,
                    onOpenChange: setCreating,
                    preferredWorkerId: writeHelp?.preferredWorkerId ?? null,
                    onCreated: (created) =>
                        change((one) => ({
                            ...one,
                            agentId: created.id,
                            repoAgent: null,
                            machineAgent: null,
                        })),
                })}
            {agents.length === 0 && (
                <p className="text-small text-muted-foreground">
                    {t('inspector.noAgents')}{' '}
                    <Link to="/agents" className="text-link underline underline-offset-3">
                        {t('inspector.createAgent')}
                    </Link>
                </p>
            )}
            <Field
                label={t('inspector.instructions')}
                description={t('inspector.refsText')}
                error={errorOf(problems, 'instructions')}
                labelAction={
                    writeHelp && (
                        <HelpMeWrite
                            workspaceId={writeHelp.workspaceId}
                            preferredWorkerId={writeHelp.preferredWorkerId ?? null}
                            field="nodeInstructions"
                            fieldLabel={t('inspector.instructions')}
                            disabled={readOnly}
                            getValue={() => node.instructions}
                            getContext={() => [
                                { label: 'Block title', value: node.title },
                                { label: 'Agent', value: agent?.name ?? '' },
                                { label: 'Agent description', value: agent?.description ?? '' },
                                {
                                    label: 'Outputs',
                                    value: outputs
                                        .map(({ label, fields }) =>
                                            fields.length === 0
                                                ? label
                                                : `${label} (${fields.join(', ')})`,
                                        )
                                        .join('; '),
                                },
                                {
                                    label: 'Inputs it reads',
                                    value: node.inputs.join(', '),
                                },
                            ]}
                            onApply={(text) => change((one) => ({ ...one, instructions: text }))}
                        />
                    )
                }
            >
                <TranslatedMarkdownEditor
                    kind="task-instructions"
                    fieldLabel={t('inspector.instructions')}
                    rows={4}
                    value={node.instructions}
                    readOnly={readOnly}
                    placeholder={t('inspector.instructionsPlaceholder')}
                    onValueChange={(text) => change((one) => ({ ...one, instructions: text }))}
                />
            </Field>
            <NodeReposField
                node={node}
                repositories={repositories}
                readOnly={readOnly}
                onChange={onChange}
            />
            <AgentInputs
                node={node}
                graph={graph}
                error={errorOf(problems, 'inputs')}
                outputsOf={outputsOf}
                readOnly={readOnly}
                onChange={change}
            />
            <CanCall
                node={node}
                agent={agent}
                blocks={blocks}
                readOnly={readOnly}
                onChange={change}
            />
            <AgentRules
                node={node}
                agent={agent}
                blocks={blocks}
                outputs={outputs}
                readOnly={readOnly}
                onChange={change}
            />
            <AgentSplitSection node={node} graph={graph} readOnly={readOnly} onChange={change} />
            <AgentUpdateTicketSection node={node} readOnly={readOnly} onChange={change} />
            {writeHelp && (
                <AgentTestsSection
                    workspaceId={writeHelp.workspaceId}
                    node={node}
                    graph={graph}
                    readOnly={readOnly}
                    onChange={change}
                    onWire={onWire}
                    onLoopMax={onLoopMax}
                />
            )}
            {writeHelp && (
                <AgentMemorySection
                    node={node}
                    workspaceId={writeHelp.workspaceId}
                    {...(waitHooks ? { projectId: waitHooks.projectId } : {})}
                    readOnly={readOnly}
                    onChange={change}
                />
            )}
        </>
    );
}

/**
 * Milestones, rules and the checks before hand-off: the library agent's, read-only, then the
 * block's own, which only this pipeline uses.
 */
function AgentRules({
    node,
    agent,
    blocks,
    outputs,
    readOnly,
    onChange,
}: {
    readonly node: AgentNode;
    readonly agent: Agent | undefined;
    readonly blocks: readonly Block[];
    readonly outputs: readonly NodeOutput[];
    readonly readOnly: boolean;
    readonly onChange: (update: (agent: AgentNode) => AgentNode) => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const ids = { milestones: useId(), rules: useId(), checks: useId() };
    const milestones = [...(agent?.milestones ?? []), ...node.milestones];
    const heading = 'text-[0.8125rem] font-semibold';
    return (
        <>
            <section aria-labelledby={ids.milestones} className="flex flex-col gap-2">
                <h3 id={ids.milestones} className={heading}>
                    {t('inspector.milestones')}
                </h3>
                <MilestonesField
                    compact
                    milestones={node.milestones}
                    inherited={agent?.milestones}
                    readOnly={readOnly}
                    onChange={(list) => onChange((one) => ({ ...one, milestones: list }))}
                />
            </section>
            <section
                id={`rules-${node.id}`}
                aria-labelledby={ids.rules}
                className="flex scroll-mt-4 flex-col gap-2"
            >
                <h3 id={ids.rules} className={heading}>
                    {t('inspector.rules')}
                </h3>
                <RulesField
                    compact
                    rules={node.rules}
                    inherited={agent?.rules}
                    milestones={milestones}
                    blocks={blocks}
                    readOnly={readOnly}
                    onChange={(list) => onChange((one) => ({ ...one, rules: list }))}
                />
            </section>
            <section aria-labelledby={ids.checks} className="flex flex-col gap-2">
                <h3 id={ids.checks} className={heading}>
                    {t('inspector.checks')}
                </h3>
                <ChecksField
                    compact
                    checks={node.checks}
                    inherited={agent?.checks}
                    outputs={outputs}
                    milestones={milestones}
                    blocks={blocks}
                    readOnly={readOnly}
                    onChange={(list) => onChange((one) => ({ ...one, checks: list }))}
                />
            </section>
        </>
    );
}

/** Inputs: the upstream fields the agent reads, and its notes from its last run. */
function AgentInputs({
    node,
    graph,
    error,
    outputsOf,
    readOnly,
    onChange,
}: {
    readonly node: AgentNode;
    readonly graph: PipelineGraph;
    readonly error?: string;
    readonly outputsOf: (node: PipelineNode) => NodeOutput[];
    readonly readOnly: boolean;
    readonly onChange: (update: (agent: AgentNode) => AgentNode) => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const headingId = useId();
    const upstream = upstreamOf(graph, node.id);
    const candidates = graph.nodes
        .filter(({ id }) => upstream.has(id))
        .flatMap((one) => {
            const title = nodeTitle(one);
            if (title === null) return [];
            const fields = outputsOf(one).flatMap(({ fields: list }) => list);
            return [...new Set(fields)].map((field) => refTo(title, field));
        })
        .filter((ref) => !node.inputs.includes(ref));

    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-2">
            <h3 id={headingId} className="text-[0.8125rem] font-semibold">
                {t('inspector.inputs')}
            </h3>
            {error && <FieldProblem message={error} />}
            {node.inputs.length > 0 && (
                <ul className="flex flex-wrap gap-1.5">
                    {node.inputs.map((ref) => (
                        <li
                            key={ref}
                            className="inline-flex h-6 items-center gap-1 rounded-[6px] bg-muted-bg ps-1.5 pe-0.5 font-mono text-[0.6875rem] text-code-text"
                        >
                            {ref}
                            {!readOnly && (
                                <button
                                    type="button"
                                    aria-label={t('inspector.removeInput', { name: ref })}
                                    className="inline-flex size-5 items-center justify-center rounded-[4px] text-muted-foreground hover:bg-active-bg"
                                    onClick={() =>
                                        onChange((one) => ({
                                            ...one,
                                            inputs: one.inputs.filter((input) => input !== ref),
                                        }))
                                    }
                                >
                                    <X aria-hidden="true" className="size-3" />
                                </button>
                            )}
                        </li>
                    ))}
                </ul>
            )}
            {!readOnly && node.inputs.length < MAX_PIPELINE_LIST_LENGTH && (
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={candidates.length === 0}
                            className="self-start px-1 text-link"
                        >
                            <Plus aria-hidden="true" className="size-3.5!" />
                            {t('inspector.addInput')}
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="min-w-56">
                        <DropdownMenuLabel>{t('inspector.upstreamFields')}</DropdownMenuLabel>
                        {candidates.map((ref) => (
                            <DropdownMenuItem
                                key={ref}
                                className="font-mono text-[0.75rem]"
                                onSelect={() =>
                                    onChange((one) => ({ ...one, inputs: [...one.inputs, ref] }))
                                }
                            >
                                {ref}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
            {!readOnly && candidates.length === 0 && node.inputs.length === 0 && (
                <p className="text-small text-muted-foreground">{t('inspector.noUpstream')}</p>
            )}
            <Checkbox
                label={t('inspector.lastRunNotes')}
                checked={node.lastRunNotes}
                disabled={readOnly}
                onChange={(event) => {
                    const checked = event.target.checked;
                    onChange((one) => ({ ...one, lastRunNotes: checked }));
                }}
            />
        </section>
    );
}

/** Can call: the agent's own tools, the extra ones (removable), and "Ask a person". */
function CanCall({
    node,
    agent,
    blocks,
    readOnly,
    onChange,
}: {
    readonly node: AgentNode;
    readonly agent: Agent | undefined;
    readonly blocks: readonly Block[];
    readonly readOnly: boolean;
    readonly onChange: (update: (agent: AgentNode) => AgentNode) => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const headingId = useId();
    const byId = new Map(blocks.map((block) => [block.id, block]));
    const own = (agent?.tools ?? []).flatMap((id) => byId.get(id) ?? []);
    const extra = node.extraTools.filter((id) => !agent?.tools.includes(id));
    const addable = blocks.filter(
        (block) =>
            block.usableAsTool &&
            !node.extraTools.includes(block.id) &&
            !(agent?.tools ?? []).includes(block.id),
    );
    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-2">
            <div>
                <h3 id={headingId} className="text-[0.8125rem] font-semibold">
                    {t('inspector.canCall')}
                </h3>
                <p className="text-small text-muted-foreground">{t('inspector.canCallText')}</p>
            </div>
            <ul className="flex flex-col gap-1.5">
                {own.map((block) => (
                    <ToolRow
                        key={block.id}
                        icon={<BlockIcon look={block.kind} size="sm" />}
                        name={block.name}
                        text={t('inspector.fromAgent')}
                    />
                ))}
                {extra.map((id) => {
                    const block = byId.get(id);
                    return (
                        <ToolRow
                            key={id}
                            icon={<BlockIcon look={block?.kind ?? 'tool'} size="sm" />}
                            name={block?.name ?? t('map.missingBlock')}
                            text={t(`inspector.toolWait.${block?.kind ?? 'script'}`, {
                                seconds: block === undefined ? undefined : toolSecondsOf(block),
                            })}
                            onRemove={
                                readOnly
                                    ? undefined
                                    : () =>
                                          onChange((one) => ({
                                              ...one,
                                              extraTools: one.extraTools.filter(
                                                  (tool) => tool !== id,
                                              ),
                                          }))
                            }
                            removeLabel={t('inspector.removeTool', { name: block?.name ?? id })}
                        />
                    );
                })}
                <ToolRow
                    icon={
                        <span
                            aria-hidden="true"
                            className="inline-flex size-7 flex-none items-center justify-center rounded-[8px] bg-warn-bg text-warn-text"
                        >
                            <UserRound className="size-3.5" strokeWidth={1.8} />
                        </span>
                    }
                    name={t('map.askPerson')}
                    text={t('inspector.askPersonText')}
                    warn
                />
            </ul>
            {!readOnly && (
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={addable.length === 0}
                            className="self-start px-1 text-link"
                        >
                            <Plus aria-hidden="true" className="size-3.5!" />
                            {t('inspector.addTool')}
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="min-w-60">
                        {addable.map((block) => (
                            <DropdownMenuItem
                                key={block.id}
                                onSelect={() =>
                                    onChange((one) => ({
                                        ...one,
                                        extraTools: [...one.extraTools, block.id],
                                    }))
                                }
                            >
                                <BlockIcon look={block.kind} size="sm" />
                                {block.name}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
        </section>
    );
}

function ToolRow({
    icon,
    name,
    text,
    warn = false,
    onRemove,
    removeLabel,
}: {
    readonly icon: ReactNode;
    readonly name: string;
    readonly text: string;
    readonly warn?: boolean;
    readonly onRemove?: () => void;
    readonly removeLabel?: string;
}) {
    return (
        <li className="flex items-center gap-2 rounded-box border border-line p-2">
            {icon}
            <span className="flex min-w-0 flex-1 flex-col leading-[1.0625rem]">
                <span className="font-semibold [overflow-wrap:anywhere]">{name}</span>
                <span className={`text-small ${warn ? 'text-warn-text' : 'text-muted-foreground'}`}>
                    {text}
                </span>
            </span>
            {onRemove && (
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={removeLabel}
                    className="size-7 flex-none p-0 text-muted-foreground"
                    onClick={onRemove}
                >
                    <X aria-hidden="true" />
                </Button>
            )}
        </li>
    );
}

/** A library block: what it is, and the text each of its inputs gets. */
function LibraryBlockSettings({
    node,
    block,
    repositories,
    readOnly,
    onChange,
}: {
    readonly node: Extract<PipelineNode, { kind: 'block' }>;
    readonly block: Block | undefined;
    readonly repositories: readonly MapRepository[];
    readonly readOnly: boolean;
    readonly onChange: (update: (node: PipelineNode) => PipelineNode) => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const headingId = useId();
    if (block === undefined) {
        return <p className="text-err-text">{t('inspector.blockMissing')}</p>;
    }
    const valueOf = (name: string) => node.inputs.find((input) => input.name === name)?.value ?? '';
    return (
        <>
            {block.description && <p className="text-muted-foreground">{block.description}</p>}
            {block.inputs.length > 0 && (
                <section aria-labelledby={headingId} className="flex flex-col gap-2">
                    <h3 id={headingId} className="text-[0.8125rem] font-semibold">
                        {t('inspector.inputs')}
                    </h3>
                    {block.inputs.map((input) => (
                        <Field
                            key={input.name}
                            label={<span className="font-mono">{input.name}</span>}
                            description={input.description || undefined}
                            required={input.required}
                        >
                            <Input
                                inputSize="sm"
                                value={valueOf(input.name)}
                                readOnly={readOnly}
                                placeholder={t('inspector.inputPlaceholder')}
                                onChange={(event) =>
                                    onChange((one) =>
                                        one.kind === PipelineNodeKind.enum.block
                                            ? {
                                                  ...one,
                                                  inputs: [
                                                      ...one.inputs.filter(
                                                          ({ name }) => name !== input.name,
                                                      ),
                                                      {
                                                          name: input.name,
                                                          value: event.target.value,
                                                      },
                                                  ],
                                              }
                                            : one,
                                    )
                                }
                            />
                        </Field>
                    ))}
                </section>
            )}
            {block.kind === 'script' && (
                <>
                    <NodeReposField
                        node={node}
                        repositories={repositories}
                        readOnly={readOnly}
                        onChange={onChange}
                    />
                    <RunInField node={node} readOnly={readOnly} onChange={onChange} />
                </>
            )}
        </>
    );
}

/** A flow block's flow: "Pick a flow" on a placeholder, or the one it runs. */
function FlowPicker({
    value,
    flows,
    readOnly,
    onPick,
}: {
    readonly value: string | null;
    readonly flows: readonly Block[];
    readonly readOnly: boolean;
    readonly onPick: (flow: Block) => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const id = useId();
    return (
        <div className="flex flex-col gap-1.5">
            <label htmlFor={id} className="font-medium">
                {t('inspector.flow')}
            </label>
            <Select
                value={value ?? undefined}
                disabled={readOnly || flows.length === 0}
                onValueChange={(picked) => {
                    const flow = flows.find((one) => one.id === picked);
                    if (flow) onPick(flow);
                }}
            >
                <SelectTrigger id={id} inputSize="sm">
                    <SelectValue
                        placeholder={
                            flows.length === 0 ? t('inspector.noFlows') : t('inspector.pickFlow')
                        }
                    />
                </SelectTrigger>
                <SelectContent>
                    {flows.map((flow) => (
                        <SelectItem key={flow.id} value={flow.id}>
                            {flow.name}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            {value === null && (
                <p className="text-small text-muted-foreground">{t('inspector.pickFlowText')}</p>
            )}
        </div>
    );
}

/**
 * "Several outputs": a condition's branches, each a name and the expression that picks it,
 * then Other. Without any, the condition has its one expression and Yes and No.
 */
function BranchesField({
    branches,
    readOnly,
    onBranches,
}: {
    readonly branches: readonly ConditionBranch[];
    readonly readOnly: boolean;
    readonly onBranches: InspectorProps['onBranches'];
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const headingId = useId();
    const update = (index: number, change: Partial<ConditionBranch>) =>
        onBranches(branches.map((one, at) => (at === index ? { ...one, ...change } : one)));
    const rename = (index: number, label: string) => {
        const old = branches[index];
        if (old === undefined) return;
        const taken = new Set(
            branches
                .filter((_, at) => at !== index)
                .map(({ key }) => key)
                .concat('other'),
        );
        const key = uniqueKey(keyOf(label || 'output'), taken);
        onBranches(
            branches.map((one, at) => (at === index ? { ...one, label, key } : one)),
            new Map([[old.key, key]]),
        );
    };
    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-2">
            <h3 id={headingId} className="text-[0.8125rem] font-semibold">
                {t('inspector.branches')}
            </h3>
            <p className="text-small text-muted-foreground">{t('inspector.branchesText')}</p>
            {branches.map((branch, index) => (
                <div
                    key={index}
                    className="flex flex-col gap-1.5 rounded-box border border-line p-2"
                >
                    <div className="flex items-center gap-1.5">
                        <Input
                            inputSize="sm"
                            value={branch.label}
                            maxLength={40}
                            readOnly={readOnly}
                            aria-label={t('inspector.branchLabel', { index: index + 1 })}
                            onChange={(event) => rename(index, event.target.value)}
                        />
                        {!readOnly && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="size-7 flex-none p-0 text-muted-foreground"
                                aria-label={t('inspector.removeBranch', { name: branch.label })}
                                onClick={() => onBranches(branches.filter((_, at) => at !== index))}
                            >
                                <X aria-hidden="true" />
                            </Button>
                        )}
                    </div>
                    <CodeEditor
                        singleLine
                        language="plain"
                        tokens={EXPRESSION_REFS}
                        value={branch.expression}
                        readOnly={readOnly}
                        placeholder='@Ticket.type == "Bug"'
                        aria-label={t('inspector.branchExpression', { name: branch.label })}
                        onValueChange={(expression) =>
                            update(index, { expression: expression.slice(0, 500) })
                        }
                    />
                </div>
            ))}
            {branches.length > 0 && (
                <p className="text-small text-muted-foreground">{t('inspector.otherText')}</p>
            )}
            {!readOnly && branches.length < MAX_PIPELINE_LIST_LENGTH && (
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="self-start"
                    onClick={() => {
                        const label = t('inspector.newOutput');
                        const taken = new Set([...branches.map(({ key }) => key), 'other']);
                        onBranches([
                            ...branches,
                            { key: uniqueKey(keyOf(label), taken), label, expression: '' },
                        ]);
                    }}
                >
                    <Plus aria-hidden="true" />
                    {t('inspector.addBranch')}
                </Button>
            )}
        </section>
    );
}

/** How long an agent waits for a block it calls, in seconds. */
function toolSecondsOf(block: Block): number {
    switch (block.kind) {
        case 'http':
            return block.request.timeoutSeconds;
        case 'script':
            return block.script.timeoutSeconds;
        case 'mcp':
            return block.timeoutSeconds;
        case 'subpipeline':
            return block.toolTimeoutSeconds;
    }
}

/** The messages of the problems at `field`, one after another; undefined when it has none. */
function errorOf(
    problems: readonly InspectorProblem[] | undefined,
    field: InspectorField,
): string | undefined {
    const messages = (problems ?? [])
        .filter((one) => one.field === field)
        .map((one) => one.message);
    return messages.length > 0 ? messages.join(' ') : undefined;
}
