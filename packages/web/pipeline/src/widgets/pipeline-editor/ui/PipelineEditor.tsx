import { useQuery } from '@tanstack/react-query';
import { Link, useBlocker } from '@tanstack/react-router';
import { ArrowLeft, ListChecks, Sparkles, Undo2 } from 'lucide-react';
import {
    CONDITION_NO_KEY,
    CONDITION_OTHER_KEY,
    CONDITION_YES_KEY,
    FAILED_OUTPUT_KEY,
    FLOW_NEXT_KEY,
    InvalidPipelineBody,
    PipelineGraph,
    PERSON_BUILT_IN_FIELDS,
    PipelineNodeKind,
    applyPipelineChange,
    defaultPipelineGraph,
    emptyPipelineGraph,
    loopEdgeIds,
    triagePipelineGraph,
    codeCiPipelineGraph,
    newPushNode,
    newWaitNode,
    nodeOutputs,
    pipelineProblems,
    pipelineWarnings,
    type Agent,
    type AgentNode,
    type Block,
    type BlockKind,
    type NodeOutput,
    type Pipeline,
    type PipelineCatalog,
    type PipelineChangeResult,
    type PipelineNode,
    type PipelinePosition,
    type PipelineProblem,
    type StarterPipeline,
    type StartTrigger,
} from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertTitle,
    Badge,
    Button,
    TooltipProvider,
} from '@landed/design-system';
import { agentQueries, blockQueries } from '@landed/web-library';
import { repositoryQueries } from '@landed/web-projects';
import {
    AiChangeStatus,
    ApiError,
    COMMON_NAMESPACE,
    FILLS_FRAME_FROM_LG,
    LoadFailed,
    setAiChangeState,
    useAiChangeState,
    useAiPipelineChange,
    useAnnounce,
    useApiClient,
    useProvidePageContext,
    type AiPipelineChange,
} from '@landed/web-shell';
import { NodeChangeset, ReactFlowProvider, useNodesInitialized, useReactFlow } from '@xyflow/react';
import {
    useCallback,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type ReactNode,
    type Ref,
} from 'react';
import { useTranslation } from 'react-i18next';
import { PipelineChangeList, PipelineIcon, pipelineQueries } from '../../../entities/pipeline';
import { useSavePipeline } from '../../../features/save-pipeline';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import { useCanEditPipeline } from '../../../shared/lib/useCanEditPipeline';
import {
    addNode,
    applyFlowChanges,
    flowNodes,
    initialEditor,
    newAgentNode,
    newRunTestsBlock,
    newWriteTestsBlock,
    newConditionNode,
    newDoneNode,
    newOutputNode,
    newLibraryBlockNode,
    newNodeId,
    newPersonNode,
    pickFlow,
    removeNode,
    replaceGraph,
    selectNode,
    setLoopMax,
    setReturnMode,
    setBranches,
    setWait,
    setOutputs,
    updateNode,
    wireOutput,
    reconnectWire,
    setWireBend,
    type EditorState,
    type MapFlowNode,
    withEdgeIds,
} from '../model/editor-state';
import { fieldOfProblem, type InspectorProblem } from '../model/problem-fields';
import { MapContext, mapFlowsOf, type MapContextValue } from '../model/map-context';
import { useFileAgentSkills } from '../model/useFileAgentSkills';
import { useNodeLabel } from '../model/useNodeLabel';
import { sidePanelMax, useElementWidth, useSidePanelWidth } from '../model/side-panel-width';
import { AddToolbar, type AddChoice } from './AddToolbar';
import { BlockPicker } from './BlockPicker';
import { Inspector, type WriteHelpPlace } from './Inspector';
import type { MapRepository } from './RepositoryFields';
import { type MapWire } from './MapEdge';
import { MapCanvas } from './MapCanvas';
import { SidePanel } from './SidePanel';
import { openWidthOf } from './MapNode';
import { shiftsFor, type OpenBlock, type Shift } from './open-shifts';
import type { WaitHookPlace } from './WaitSettings';
import { TemplateMenu } from './TemplateMenu';
import type { RepoAgentPlace } from './RepoAgentGroups';
import { NewAgentSlotContext, type NewAgentSlot } from '../model/new-agent-slot';
import { wiresOf } from './wires';

const CONFLICT = 409;
const UNPROCESSABLE = 422;

/** The wire colours the canvas, its ports and its legend read. */
const WIRE_VARIABLES = {
    '--wire-output': 'var(--bar-2)',
    '--wire-passed': 'var(--line-3)',
    '--wire-failed': 'color-mix(in oklab, var(--err) 55%, var(--bg))',
} as CSSProperties;

export interface PipelineEditorProps {
    readonly workspaceId: string;
    readonly projectId: string;
    /** Which of the project's pipelines. */
    readonly pipelineId: string;
    /** The "New agent" dialog its agent blocks offer; the app composes it. */
    readonly newAgent?: NewAgentSlot;
}

/**
 * A project's pipeline: "Pipeline" with "Save pipeline", then the map editor — the Add
 * toolbar, the map and the selected block's inspector. A project with nothing saved starts
 * empty: only its entry point ("When · Ticket created"); "Start from a template" in the
 * toolbar replaces the map with a starter one. Owners and Admins edit; Members read the map.
 */
export function PipelineEditor({
    workspaceId,
    projectId,
    pipelineId,
    newAgent,
}: PipelineEditorProps) {
    const api = useApiClient();
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    // Bumped by "Reload", so the editor starts again from the pipeline as stored now.
    const [loadCount, setLoadCount] = useState(0);
    // The template picked from "Start from a template", if any: it replaces the map, unsaved,
    // and starts the editor again.
    const [template, setTemplate] = useState<StarterPipeline | null>(null);
    const pipeline = useQuery({
        ...pipelineQueries.one(api, workspaceId, projectId, pipelineId),
        staleTime: Infinity,
    });
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const blocks = useQuery(blockQueries.list(api, workspaceId));
    const project = useQuery(pipelineQueries.project(api, workspaceId, projectId));
    const repositories = useQuery(repositoryQueries.list(api, workspaceId));
    // What "Ask AI" attaches to a message asked from this page.
    useProvidePageContext(
        project.data && pipeline.data
            ? {
                  kind: 'pipeline',
                  id: projectId,
                  title: `${project.data.name} · ${pipeline.data.name}`,
              }
            : null,
    );

    if (pipeline.data && agents.data && blocks.data && project.data && repositories.data) {
        const all = repositories.data.repositories;
        // "Help me write" prefers a worker that has the project's primary repository.
        const primary = all.find(({ id }) => id === project.data.repositoryIds[0]);
        return (
            <NewAgentSlotContext.Provider value={newAgent ?? null}>
                <ReactFlowProvider key={`${loadCount}-${template ?? 'saved'}`}>
                    <LoadedPipeline
                        workspaceId={workspaceId}
                        projectId={projectId}
                        pipeline={pipeline.data}
                        graph={
                            template === 'triage'
                                ? triagePipelineGraph(agents.data.agents)
                                : template === 'codeCi'
                                  ? codeCiPipelineGraph(agents.data.agents)
                                  : template === 'simple'
                                    ? defaultPipelineGraph(agents.data.agents)
                                    : (pipeline.data.graph ?? emptyPipelineGraph())
                        }
                        fromTemplate={template !== null}
                        onTemplate={setTemplate}
                        version={pipeline.data.version}
                        agents={agents.data.agents}
                        blocks={blocks.data.blocks}
                        repositories={all.map(({ key, name }) => ({ key, name }))}
                        workerId={primary?.locations[0]?.workerId ?? null}
                        projectRepositoryKeys={project.data.repositoryIds.flatMap((id) => {
                            const repository = all.find((one) => one.id === id);
                            return repository ? [repository.key] : [];
                        })}
                        onReload={() => {
                            void pipeline.refetch().then(() => {
                                setTemplate(null);
                                setLoadCount((count) => count + 1);
                            });
                        }}
                    />
                </ReactFlowProvider>
            </NewAgentSlotContext.Provider>
        );
    }
    if (
        pipeline.isError ||
        agents.isError ||
        blocks.isError ||
        project.isError ||
        repositories.isError
    ) {
        return (
            <LoadFailed
                onRetry={() => {
                    void project.refetch();
                    void pipeline.refetch();
                    void agents.refetch();
                    void blocks.refetch();
                    void repositories.refetch();
                }}
            />
        );
    }
    return (
        <div aria-busy="true" className="flex flex-col gap-4">
            <p className="sr-only">{tCommon('pending')}</p>
            <span aria-hidden="true" className="m-skel h-12 w-96 rounded-box" />
            <span aria-hidden="true" className="m-skel h-[36rem] w-full rounded-panel" />
        </div>
    );
}

/** A problem shown in the banner and on the map; `invalidSettings` is the schema's. */
type EditorProblem =
    | PipelineProblem
    | {
          readonly code: 'invalidSettings';
          readonly nodeId?: string;
          /** Which setting, as a readable path ("outputs › 2 › label"), and the schema's reason. */
          readonly field?: string;
          readonly reason?: string;
          /** Where in the graph the schema refused it, for the inspector to show it by its field. */
          readonly path?: readonly PropertyKey[];
          /** For a wire's setting: the output it leaves. */
          readonly output?: string;
      };

const SaveFailure = { None: 'none', Conflict: 'conflict', Failed: 'failed' } as const;
type SaveFailure = (typeof SaveFailure)[keyof typeof SaveFailure];

function LoadedPipeline({
    workspaceId,
    projectId,
    pipeline,
    graph,
    version,
    agents,
    blocks,
    repositories,
    workerId,
    projectRepositoryKeys,
    fromTemplate,
    onTemplate,
    onReload,
}: {
    readonly workspaceId: string;
    readonly projectId: string;
    readonly pipeline: Pipeline;
    readonly graph: PipelineGraph;
    /** Whether the map is a template just picked: it counts as an unsaved change. */
    readonly fromTemplate: boolean;
    readonly onTemplate: (template: StarterPipeline) => void;
    readonly version: number;
    readonly agents: readonly Agent[];
    readonly blocks: readonly Block[];
    readonly repositories: readonly MapRepository[];
    /** The worker "Help me write" tries first. */
    readonly workerId: string | null;
    /** The project's repositories, by key: their agent files are offered to agent blocks. */
    readonly projectRepositoryKeys: readonly string[];
    readonly onReload: () => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const canEdit = useCanEditPipeline();
    const save = useSavePipeline(workspaceId, projectId, pipeline.id);
    const announce = useAnnounce();
    const headingId = useId();
    return (
        <MapEditor
            graph={graph}
            version={version}
            agents={agents}
            blocks={blocks}
            repositories={repositories}
            readOnly={!canEdit}
            writeHelp={{ workspaceId, preferredWorkerId: workerId }}
            waitHooks={{ workspaceId, projectId }}
            repoAgentPlace={{ workspaceId, repositoryKeys: projectRepositoryKeys }}
            startDirty={fromTemplate}
            aiPipelineId={pipeline.id}
            toolbarEnd={({ dirty }) => (
                <TemplateMenu
                    dirty={dirty}
                    onPick={(picked) => {
                        onTemplate(picked);
                        announce(t('starter.applied', { name: t(`starter.${picked}`) }));
                    }}
                />
            )}
            onReload={onReload}
            saving={save.isPending}
            labelledBy={headingId}
            problemsOf={pipelineProblems}
            persist={(next, at, done) =>
                save.mutate(
                    { graph: next, version: at },
                    {
                        onSuccess: (saved) => {
                            done.saved(saved.version);
                            announce(t('saved'), { snackbar: 'ok' });
                        },
                        onError: (error) => {
                            const body =
                                error instanceof ApiError && error.status === UNPROCESSABLE
                                    ? InvalidPipelineBody.safeParse(error.body)
                                    : null;
                            done.failed(error, body?.success ? body.data.problems : null);
                        },
                    },
                )
            }
            header={({ dirty, version: at, onSave }) => (
                <div className="flex flex-wrap items-center gap-3">
                    <div className="flex min-w-0 flex-[1_1_22rem] flex-col gap-1">
                        <Link
                            to="/projects/$projectId/pipelines"
                            params={{ projectId }}
                            className="inline-flex w-fit items-center gap-1 text-small text-muted-foreground no-underline hover:text-foreground"
                        >
                            <ArrowLeft aria-hidden="true" className="size-3.5" />
                            {t('pipelines.back')}
                        </Link>
                        <div className="flex min-w-0 items-center gap-2.5">
                            <PipelineIcon pipeline={pipeline} />
                            <h2 id={headingId} className="text-h2 [overflow-wrap:anywhere]">
                                {pipeline.name}
                            </h2>
                            {pipeline.isDefault && (
                                <Badge variant="neutral">{t('pipelines.default')}</Badge>
                            )}
                        </div>
                        <p className="text-muted-foreground">
                            {canEdit ? t('intro') : t('readOnly')}
                        </p>
                    </div>
                    {canEdit && (
                        <div className="flex items-center gap-3">
                            <span aria-live="polite" className="text-small text-muted-foreground">
                                {dirty ? t('unsaved') : at === 0 ? t('notSavedYet') : ''}
                            </span>
                            <Button type="button" onClick={onSave} disabled={save.isPending}>
                                {t('save')}
                            </Button>
                        </div>
                    )}
                </div>
            )}
        />
    );
}

/** What a save hands back to the map editor. */
export interface MapSaveOutcome {
    readonly saved: (version: number) => void;
    /** A refusal; `problems` when the API listed the map's problems. */
    readonly failed: (error: unknown, problems: readonly PipelineProblem[] | null) => void;
}

/** A sub-pipeline's map: what it adds to the editor. */
export interface SubPipelineMapSettings {
    /** The names of its inputs, which its Input node hands on. */
    readonly inputNames: readonly string[];
    /** Its outputs, which its Output nodes finish with. */
    readonly outputs: readonly { readonly key: string; readonly label: string }[];
    /** What the map shows beside it while no block is selected: the sub-pipeline's settings. */
    readonly rail: ReactNode;
    /** Whether a setting beside the map changed since the last save. */
    readonly settingsDirty: boolean;
    /** The flow's own block id: it cannot be put on its own map. */
    readonly flowId: string;
}

export interface MapEditorProps {
    readonly graph: PipelineGraph;
    readonly version: number;
    readonly agents: readonly Agent[];
    readonly blocks: readonly Block[];
    readonly readOnly: boolean;
    readonly onReload: () => void;
    readonly saving: boolean;
    /** The id of the heading the editor is named by. */
    readonly labelledBy: string;
    /** The map's problems, by the rules of its kind. */
    readonly problemsOf: (graph: PipelineGraph, catalog: PipelineCatalog) => PipelineProblem[];
    /** Saves the map on `version`; the outcome says how it went. */
    readonly persist: (graph: PipelineGraph, version: number, done: MapSaveOutcome) => void;
    /** The heading and the Save button, above the banners. */
    readonly header: (state: {
        readonly dirty: boolean;
        readonly version: number;
        readonly onSave: () => void;
    }) => ReactNode;
    /** Set on a sub-pipeline's map. */
    readonly subPipeline?: SubPipelineMapSettings;
    /** The workspace's repositories, for the blocks that pick theirs. */
    readonly repositories: readonly MapRepository[];
    /** Whether the map as loaded already counts as unsaved (a template just picked). */
    readonly startDirty?: boolean;
    /** Where "Help me write" on the blocks' text fields runs; without it, it is not offered. */
    readonly writeHelp?: WriteHelpPlace;
    /** Where a Wait block's webhook is made: the project; unset on a flow's map. */
    readonly waitHooks?: WaitHookPlace;
    /** What the Add toolbar ends with, e.g. "Start from a template". */
    readonly toolbarEnd?: (state: { readonly dirty: boolean }) => ReactNode;
    /** A project's pipeline: the id Ask AI hands its changes to this editor by. */
    readonly aiPipelineId?: string;
    /** Where agent blocks' repository agents come from; without it none are offered. */
    readonly repoAgentPlace?: RepoAgentPlace;
}

/** An Ask AI change applied to the map, not saved yet: the map before it, and what it did. */
interface AppliedAiChange {
    readonly change: AiPipelineChange;
    readonly before: EditorState;
    readonly result: PipelineChangeResult;
    /** The map's version when it was applied (it was checked against `change.baseVersion`). */
    readonly version: number;
}

/**
 * The map editor: the header, the banners, the Add toolbar, the map and the selected block's
 * inspector. A project's pipeline and a sub-pipeline share it; a sub-pipeline also has its
 * settings beside the map while no block is selected.
 */
export function MapEditor({
    graph: loaded,
    version: loadedVersion,
    agents,
    blocks,
    readOnly,
    onReload,
    saving,
    labelledBy,
    problemsOf,
    persist,
    header,
    subPipeline,
    repositories,
    startDirty = false,
    toolbarEnd,
    writeHelp,
    waitHooks,
    aiPipelineId,
    repoAgentPlace,
}: MapEditorProps) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const announce = useAnnounce();
    const flow = useReactFlow<MapFlowNode, MapWire>();
    const bannerRef = useRef<HTMLDivElement>(null);
    // The settings panel beside the map: as wide as the person made it, leaving the map room.
    const rowRef = useRef<HTMLDivElement>(null);
    const rowWidth = useElementWidth(rowRef);
    const panelWidth = useSidePanelWidth();
    const panelMax = sidePanelMax(rowWidth, panelWidth.width);
    const sidePanel = {
        width: Math.min(panelWidth.width, panelMax),
        max: panelMax,
        onResize: panelWidth.change,
        onReset: panelWidth.reset,
    };
    const [state, setState] = useState<EditorState>(() => ({
        ...initialEditor(loaded),
        dirty: startDirty,
    }));
    const [version, setVersion] = useState(loadedVersion);
    const [showProblems, setShowProblems] = useState(false);
    const [serverProblems, setServerProblems] = useState<readonly PipelineProblem[] | null>(null);
    const [failure, setFailure] = useState<SaveFailure>(SaveFailure.None);
    const [picker, setPicker] = useState<{ open: boolean; kind: BlockKind | null }>({
        open: false,
        kind: null,
    });
    const { graph } = state;
    const dirty = state.dirty || (subPipeline?.settingsDirty ?? false);

    const change = useCallback((update: (current: EditorState) => EditorState) => {
        setState((current) => withEdgeIds(update(current)));
        setServerProblems(null);
    }, []);

    // Unsaved changes: leaving the page asks first; closing the tab asks the browser.
    const dirtyRef = useRef(dirty);
    dirtyRef.current = dirty;
    const blocker = useBlocker({
        shouldBlockFn: () => dirtyRef.current,
        enableBeforeUnload: () => dirtyRef.current,
        withResolver: true,
    });

    const catalog = useMemo<PipelineCatalog>(
        () => ({
            agentIds: new Set(agents.map(({ id }) => id)),
            blocks: new Map(blocks.map((block) => [block.id, block])),
            agents: new Map(agents.map((agent) => [agent.id, agent])),
            ...(subPipeline ? { inputNames: subPipeline.inputNames } : {}),
            repositoryKeys: new Set(repositories.map(({ key }) => key)),
        }),
        [agents, blocks, subPipeline, repositories],
    );
    // An Ask AI change handed to this pipeline: applied to the map as it is, unsaved.
    const handed = useAiPipelineChange(aiPipelineId ?? '');
    const [ai, setAi] = useState<AppliedAiChange | null>(null);
    const [aiListOpen, setAiListOpen] = useState(false);
    const aiState = useAiChangeState(ai?.change.suggestionId ?? '');
    const appliedAt = useRef<number | null>(null);
    useEffect(() => {
        if (handed === null || readOnly || appliedAt.current === handed.requestedAt) return;
        appliedAt.current = handed.requestedAt;
        if (ai !== null && ai.change.suggestionId === handed.suggestionId) return;
        const result = applyPipelineChange(state.graph, handed.ops, {
            ...catalog,
            agentNames: new Map(agents.map(({ id, name }) => [id, name])),
        });
        setAi({ change: handed, before: state, result, version });
        setState((current) => replaceGraph(current, result.graph));
        setServerProblems(null);
        setShowProblems(false);
        announce(t('aiChange.applied', { count: result.notes.length }));
        setFitPending(true);
        requestAnimationFrame(() => bannerRef.current?.focus());
    }, [handed, readOnly, ai, state, catalog, agents, version, announce, t]);
    // Once the changed map's blocks are measured, it is fitted into view.
    const [fitPending, setFitPending] = useState(false);
    const nodesInitialized = useNodesInitialized();
    useEffect(() => {
        if (!fitPending || !nodesInitialized) return;
        setFitPending(false);
        void flow.fitView({ duration: 250, padding: 32, maxZoom: 1 });
    }, [fitPending, nodesInitialized, flow]);
    // "Undo" on the chat card puts the map back as it was before the change.
    useEffect(() => {
        if (ai === null || aiState?.status !== AiChangeStatus.Undone) return;
        setState((current) => replaceGraph(current, ai.before.graph, ai.before.dirty));
        setAi(null);
        announce(t('aiChange.undone'));
    }, [ai, aiState, announce, t]);
    const undoAi = () => {
        if (ai === null) return;
        setAiChangeState(ai.change.suggestionId, AiChangeStatus.Undone);
    };

    const subOutputs = subPipeline?.outputs;
    const outputLabels = useMemo(
        () =>
            subOutputs === undefined
                ? undefined
                : new Map(subOutputs.map(({ key, label }) => [key, label])),
        [subOutputs],
    );
    const outputsOf = useCallback(
        (node: PipelineNode): NodeOutput[] =>
            nodeOutputs(node, catalog).map((output) => ({
                ...output,
                // A person's answer also hands on their comment and who answered.
                fields:
                    node.kind === PipelineNodeKind.enum.person
                        ? [...new Set([...output.fields, ...PERSON_BUILT_IN_FIELDS])]
                        : output.fields,
                label:
                    node.kind === PipelineNodeKind.enum.condition
                        ? output.key === CONDITION_NO_KEY && node.branches.length === 0
                            ? t('map.no')
                            : output.key === CONDITION_YES_KEY && node.branches.length === 0
                              ? t('map.yes')
                              : output.key === CONDITION_OTHER_KEY && node.branches.length > 0
                                ? t('map.other')
                                : output.label
                        : node.kind === PipelineNodeKind.enum.block &&
                            output.key === FAILED_OUTPUT_KEY
                          ? t('map.failed')
                          : node.kind === PipelineNodeKind.enum.block &&
                              node.blockId === null &&
                              output.key === FLOW_NEXT_KEY
                            ? t('map.next')
                            : output.label,
            })),
        [catalog, t],
    );
    const loops = useMemo(() => loopEdgeIds(graph), [graph]);
    const labelOf = useNodeLabel(graph, outputLabels);

    const problems = useMemo<readonly EditorProblem[]>(() => {
        if (!showProblems) return [];
        if (serverProblems !== null) return serverProblems;
        return [...schemaProblems(graph), ...problemsOf(graph, catalog)];
    }, [showProblems, serverProblems, graph, catalog, problemsOf]);

    const describe = useCallback(
        (problem: EditorProblem): string => {
            const node = graph.nodes.find(({ id }) => id === problem.nodeId);
            const output =
                'output' in problem && problem.output !== undefined
                    ? node && node.kind !== PipelineNodeKind.enum.output
                        ? (outputsOf(node).find(({ key }) => key === problem.output)?.label ??
                          problem.output)
                        : (outputLabels?.get(problem.output) ?? problem.output)
                    : undefined;
            if (problem.code === 'invalidSettings' && problem.field !== undefined) {
                return t('problems.invalidSetting', {
                    node: labelOf(node),
                    field: problem.field,
                    reason: problem.reason ?? '',
                });
            }
            return t(`problems.${problem.code}`, {
                node: labelOf(node),
                ref: 'ref' in problem ? problem.ref : undefined,
                output,
            });
        },
        [graph, labelOf, outputsOf, outputLabels, t],
    );
    // What the map may want to change, without keeping a ticket from starting.
    const warnings = useMemo(() => pipelineWarnings(graph), [graph]);
    const problemsByNode = useMemo(() => {
        const byNode = new Map<string, string[]>();
        for (const problem of problems) {
            if (problem.nodeId === undefined) continue;
            byNode.set(problem.nodeId, [...(byNode.get(problem.nodeId) ?? []), describe(problem)]);
        }
        return byNode;
    }, [problems, describe]);

    const agentsById = useMemo(() => new Map(agents.map((agent) => [agent.id, agent])), [agents]);
    const flows = useMemo(() => mapFlowsOf(blocks), [blocks]);
    const flowOf = useCallback((blockId: string) => flows.get(blockId), [flows]);

    // The agent block opened in place, and its size while it was closed.
    const [open, setOpen] = useState<OpenBlock | null>(null);
    const toggleOpen = useCallback(
        (id: string) => {
            setOpen((current) => {
                if (current?.id === id) return null;
                const measured = flow.getNode(id)?.measured;
                return {
                    id,
                    width: measured?.width ?? 320,
                    height: measured?.height ?? 120,
                };
            });
        },
        [flow],
    );
    const addRule = useCallback(
        (id: string) => {
            change((current) =>
                selectNode(
                    updateNode(current, id, (node) =>
                        node.kind === PipelineNodeKind.enum.agent
                            ? withNewRule(node, agentsById, blocks)
                            : node,
                    ),
                    id,
                ),
            );
            requestAnimationFrame(() =>
                document
                    .getElementById(`rules-${id}`)
                    ?.scrollIntoView({ block: 'start', behavior: 'smooth' }),
            );
        },
        [change, agentsById, blocks],
    );
    const setStartTrigger = useCallback(
        (trigger: StartTrigger) =>
            change((current) => {
                const start = current.graph.nodes.find(
                    ({ kind }) => kind === PipelineNodeKind.enum.start,
                );
                if (start === undefined) return current;
                return updateNode(current, start.id, (node) =>
                    node.kind === PipelineNodeKind.enum.start ? { ...node, trigger } : node,
                );
            }),
        [change],
    );
    const openNode = open === null ? undefined : graph.nodes.find(({ id }) => id === open.id);
    const openWidth = openNode === undefined ? null : openWidthOf(openNode, flowOf);
    const shifts = useMemo(
        () => shiftsFor(open, openWidth, graph, state.flow),
        [open, openWidth, graph, state.flow],
    );

    const bendWire = useCallback(
        (edgeId: string, bend: PipelinePosition | null) =>
            change((current) => setWireBend(current, edgeId, bend)),
        [change],
    );
    // Machine and repository agents' skills, from the library's index (both editors set it).
    const fileAgentSkills = useFileAgentSkills(
        repoAgentPlace?.workspaceId ?? writeHelp?.workspaceId ?? '',
    );
    const mapContext = useMemo<MapContextValue>(
        () => ({
            graph,
            catalog,
            agents: agentsById,
            blocks: catalog.blocks as ReadonlyMap<string, Block>,
            loops,
            problems: problemsByNode,
            outputsOf,
            readOnly,
            openId: open?.id ?? null,
            onToggleOpen: toggleOpen,
            flowOf,
            onAddRule: addRule,
            subOutputLabels: outputLabels,
            fileAgentSkills,
            ...(readOnly ? {} : { onStartTrigger: setStartTrigger, onBendWire: bendWire }),
            ...(ai === null ? {} : { changeMarks: ai.result.marks }),
        }),
        [
            ai,
            setStartTrigger,
            bendWire,
            outputLabels,
            graph,
            catalog,
            agentsById,
            loops,
            problemsByNode,
            outputsOf,
            readOnly,
            open,
            toggleOpen,
            flowOf,
            addRule,
            fileAgentSkills,
        ],
    );

    const labelFor = useCallback(
        (id: string) => {
            const node = graph.nodes.find((one) => one.id === id);
            if (node === undefined) return '';
            return t(`map.nodeLabel.${node.kind}`, { name: labelOf(node) });
        },
        [graph, labelOf, t],
    );
    const nodes = useMemo(
        () =>
            flowNodes(state).map((node) => {
                const shift = shifts.get(node.id);
                return {
                    ...node,
                    ariaLabel: labelFor(node.id),
                    position: shift
                        ? { x: node.position.x + shift.x, y: node.position.y + shift.y }
                        : node.position,
                };
            }),
        [state, labelFor, shifts],
    );
    const edges = useMemo(
        () => wiresOf(state, outputsOf, loops, (node) => (node.id === open?.id ? openWidth : null)),
        [state, outputsOf, loops, open, openWidth],
    );
    const selected = graph.nodes.find(({ id }) => id === state.selectedId);
    const selectedProblems = useMemo(
        (): InspectorProblem[] =>
            selected === undefined
                ? []
                : problems
                      .filter(({ nodeId }) => nodeId === selected.id)
                      .map((problem) => ({
                          ...fieldOfProblem(problem, selected),
                          message: describe(problem),
                      })),
        [selected, problems, describe],
    );

    /** Where a new block goes: near the middle of what the map shows, on a spot no card covers. */
    const placeNew = (): PipelinePosition => {
        const element = document.querySelector('.pipeline-map');
        const rect = element?.getBoundingClientRect();
        const center = rect
            ? flow.screenToFlowPosition({
                  x: rect.left + rect.width / 2,
                  y: rect.top + rect.height / 3,
              })
            : { x: 0, y: 0 };
        const taken = flow.getNodes().map((node) => ({
            x: node.position.x,
            y: node.position.y,
            width: node.measured?.width ?? 260,
            height: node.measured?.height ?? 120,
        }));
        const width = 280;
        const height = 140;
        const free = (x: number, y: number) =>
            taken.every(
                (box) =>
                    x + width + 24 <= box.x ||
                    box.x + box.width + 24 <= x ||
                    y + height + 24 <= box.y ||
                    box.y + box.height + 24 <= y,
            );
        const start = { x: Math.round(center.x - width / 2), y: Math.round(center.y) };
        for (let ring = 0; ring <= 12; ring += 1) {
            for (const [dx, dy] of [
                [0, 0],
                [1, 0],
                [-1, 0],
                [0, 1],
                [0, -1],
                [1, 1],
                [-1, 1],
                [1, -1],
                [-1, -1],
            ] as const) {
                const x = start.x + dx * ring * 80;
                const y = start.y + dy * ring * 60;
                if (free(x, y)) return { x, y };
            }
        }
        return start;
    };

    const add = (choice: AddChoice) => {
        if (
            choice === 'script' ||
            choice === 'http' ||
            choice === 'mcp' ||
            choice === 'subpipeline' ||
            choice === 'fromBlocks'
        ) {
            setPicker({ open: true, kind: choice === 'fromBlocks' ? null : choice });
            return;
        }
        const position = placeNew();
        const node =
            choice === 'agent'
                ? newAgentNode({ position, title: uniqueTitleOf(t('toolbar.agent')) })
                : choice === 'writeTests'
                  ? newWriteTestsBlock({ position, title: uniqueTitleOf(t('toolbar.writeTests')) })
                  : choice === 'runTests'
                    ? newRunTestsBlock({ position, title: uniqueTitleOf(t('toolbar.runTests')) })
                    : choice === 'person'
                      ? newPersonNode({ position, title: uniqueTitleOf(t('toolbar.person')) })
                      : choice === 'condition'
                        ? newConditionNode({
                              position,
                              title: uniqueTitleOf(t('toolbar.condition')),
                          })
                        : choice === 'push'
                          ? newPushNode(
                                newNodeId('push'),
                                position,
                                uniqueTitleOf(t('toolbar.push')),
                            )
                          : choice === 'wait'
                            ? newWaitNode(
                                  newNodeId('wait'),
                                  position,
                                  uniqueTitleOf(t('toolbar.wait')),
                              )
                            : choice === 'output'
                              ? newOutputNode(position, subOutputs?.[0]?.key ?? 'done')
                              : newDoneNode(position);
        change((current) => addNode(current, node));
        announce(t('added', { name: labelOf(node) }));
    };
    const uniqueTitleOf = (base: string) => {
        const taken = new Set(graph.nodes.map((node) => labelOf(node).toLowerCase()));
        if (!taken.has(base.toLowerCase())) return base;
        for (let n = 2; ; n += 1) {
            if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
        }
    };

    const onSave = () => {
        if (saving) return;
        setShowProblems(true);
        setServerProblems(null);
        setFailure(SaveFailure.None);
        const parsed = PipelineGraph.safeParse(graph);
        const local = [...schemaProblems(graph), ...problemsOf(graph, catalog)];
        if (!parsed.success || local.length > 0) {
            announce(t('problemsFound', { count: local.length }));
            requestAnimationFrame(() => bannerRef.current?.focus());
            return;
        }
        persist(parsed.data, version, {
            saved: (next) => {
                setVersion(next);
                setState((current) => ({ ...current, dirty: false }));
                setShowProblems(false);
                if (ai !== null) {
                    setAiChangeState(ai.change.suggestionId, AiChangeStatus.Saved, next);
                    setAi(null);
                }
            },
            failed: (error, listed) => {
                if (error instanceof ApiError && error.status === CONFLICT) {
                    setFailure(SaveFailure.Conflict);
                } else if (listed !== null) {
                    setServerProblems(listed);
                } else setFailure(SaveFailure.Failed);
                requestAnimationFrame(() => bannerRef.current?.focus());
            },
        });
    };

    return (
        <section
            aria-labelledby={labelledBy}
            {...FILLS_FRAME_FROM_LG}
            className="flex flex-col gap-4 lg:min-h-0 lg:flex-1"
        >
            {header({ dirty, version, onSave })}
            {ai !== null && (
                <AiChangeBanner
                    ref={bannerRef}
                    applied={ai}
                    listOpen={aiListOpen}
                    onToggleList={() => setAiListOpen((open) => !open)}
                    onShow={(nodeId) => {
                        const node = flow.getNode(nodeId);
                        if (node) {
                            change((current) => selectNode(current, nodeId));
                            void flow.setCenter(node.position.x + 150, node.position.y + 50, {
                                zoom: flow.getZoom(),
                                duration: 250,
                            });
                        }
                    }}
                    onUndo={undoAi}
                />
            )}
            {failure === SaveFailure.Conflict && (
                <Alert variant="warn" ref={bannerRef} tabIndex={-1}>
                    <AlertDescription className="flex flex-wrap items-center gap-3">
                        <span className="min-w-0 flex-1">{t('conflict')}</span>
                        <Button type="button" variant="secondary" size="sm" onClick={onReload}>
                            {t('reload')}
                        </Button>
                    </AlertDescription>
                </Alert>
            )}
            {failure === SaveFailure.Failed && (
                <Alert variant="err" ref={bannerRef} tabIndex={-1}>
                    <AlertDescription>{t('failed')}</AlertDescription>
                </Alert>
            )}
            {warnings.length > 0 && problems.length === 0 && (
                <Alert variant="warn">
                    <AlertTitle>{t('warnings.title', { count: warnings.length })}</AlertTitle>
                    <AlertDescription>
                        <ul className="mt-1 flex list-disc flex-col gap-0.5 ps-4">
                            {warnings.map((warning) => (
                                <li key={`${warning.code}:${warning.nodeId}`}>
                                    {t(`warnings.${warning.code}`, {
                                        node: labelOf(
                                            graph.nodes.find(({ id }) => id === warning.nodeId),
                                        ),
                                    })}
                                </li>
                            ))}
                        </ul>
                    </AlertDescription>
                </Alert>
            )}
            {problems.length > 0 && (
                <Alert variant="err" ref={bannerRef} tabIndex={-1}>
                    <AlertTitle>{t('problemsTitle', { count: problems.length })}</AlertTitle>
                    <AlertDescription>
                        <ul className="mt-1 flex list-disc flex-col gap-0.5 ps-4">
                            {problems.map((problem, index) => (
                                <li key={index}>
                                    {problem.nodeId ? (
                                        <button
                                            type="button"
                                            className="text-left underline underline-offset-3"
                                            onClick={() => {
                                                const id = problem.nodeId ?? null;
                                                change((current) => selectNode(current, id));
                                                const node = flow.getNode(id ?? '');
                                                if (node) {
                                                    void flow.setCenter(
                                                        node.position.x + 150,
                                                        node.position.y + 50,
                                                        { zoom: flow.getZoom(), duration: 250 },
                                                    );
                                                }
                                            }}
                                        >
                                            {describe(problem)}
                                        </button>
                                    ) : (
                                        describe(problem)
                                    )}
                                </li>
                            ))}
                        </ul>
                    </AlertDescription>
                </Alert>
            )}

            <TooltipProvider>
                <div
                    style={WIRE_VARIABLES}
                    className="relative overflow-hidden rounded-[14px] border border-line bg-background lg:flex lg:min-h-96 lg:flex-1 lg:flex-col"
                >
                    {!readOnly && (
                        <AddToolbar
                            onAdd={add}
                            subPipeline={subPipeline !== undefined}
                            end={toolbarEnd?.({ dirty })}
                        />
                    )}
                    <div ref={rowRef} className="flex flex-col lg:min-h-0 lg:flex-1 lg:flex-row">
                        <div className="@container relative h-[32rem] min-w-0 flex-none lg:h-auto lg:flex-1">
                            <MapContext.Provider value={mapContext}>
                                <MapCanvas
                                    nodes={nodes}
                                    edges={edges}
                                    readOnly={readOnly}
                                    onNodesChange={(changes: NodeChangeset<MapFlowNode>) =>
                                        change((current) =>
                                            applyFlowChanges(current, unshifted(changes, shifts)),
                                        )
                                    }
                                    onConnect={(source, output, target) =>
                                        change((current) =>
                                            wireOutput(current, source, output, target),
                                        )
                                    }
                                    onReconnect={(edgeId, source, output, target) =>
                                        change((current) =>
                                            reconnectWire(current, edgeId, source, output, target),
                                        )
                                    }
                                    isValidConnection={(source, target) => {
                                        const kind = graph.nodes.find(
                                            ({ id }) => id === target,
                                        )?.kind;
                                        return (
                                            source !== target &&
                                            kind !== PipelineNodeKind.enum.start &&
                                            kind !== PipelineNodeKind.enum.input
                                        );
                                    }}
                                    onSelect={(id) => change((current) => selectNode(current, id))}
                                    hint={
                                        !readOnly &&
                                        subPipeline === undefined &&
                                        graph.nodes.every(
                                            ({ kind }) => kind === PipelineNodeKind.enum.start,
                                        )
                                            ? t('map.emptyHint')
                                            : null
                                    }
                                />
                            </MapContext.Provider>
                            {ai !== null && <ChangeLegend />}
                        </div>
                        {selected && (
                            <SidePanel {...sidePanel}>
                                <Inspector
                                    key={selected.id}
                                    node={selected}
                                    problems={selectedProblems}
                                    graph={graph}
                                    agents={agents}
                                    blocks={blocks}
                                    repositories={repositories}
                                    writeHelp={writeHelp}
                                    waitHooks={waitHooks}
                                    repoAgentPlace={repoAgentPlace}
                                    outputs={outputsOf(selected)}
                                    outputsOf={outputsOf}
                                    loops={loops}
                                    readOnly={readOnly}
                                    subOutputs={subOutputs}
                                    onChange={(update) =>
                                        change((current) =>
                                            updateNode(current, selected.id, update),
                                        )
                                    }
                                    onOutputs={(outputs, renamed) =>
                                        change((current) =>
                                            setOutputs(current, selected.id, outputs, renamed),
                                        )
                                    }
                                    onWire={(output, target) =>
                                        change((current) =>
                                            wireOutput(current, selected.id, output, target),
                                        )
                                    }
                                    onLoopMax={(edgeId, maxLoops) =>
                                        change((current) => setLoopMax(current, edgeId, maxLoops))
                                    }
                                    onReturnMode={(edgeId, returnMode) =>
                                        change((current) =>
                                            setReturnMode(current, edgeId, returnMode),
                                        )
                                    }
                                    flows={blocks.filter(
                                        (block) =>
                                            block.kind === 'subpipeline' &&
                                            block.id !== subPipeline?.flowId,
                                    )}
                                    onPickFlow={(picked) =>
                                        change((current) => pickFlow(current, selected.id, picked))
                                    }
                                    onBranches={(branches, renamed) =>
                                        change((current) =>
                                            setBranches(current, selected.id, branches, renamed),
                                        )
                                    }
                                    onWait={(update, renamed) =>
                                        change((current) =>
                                            setWait(current, selected.id, update, renamed),
                                        )
                                    }
                                    onRemove={() => {
                                        announce(t('removed', { name: labelOf(selected) }));
                                        change((current) => removeNode(current, selected.id));
                                    }}
                                    onClose={() => change((current) => selectNode(current, null))}
                                />
                            </SidePanel>
                        )}
                        {!selected && subPipeline && (
                            <SidePanel {...sidePanel}>
                                <aside
                                    aria-label={t('sub.settings')}
                                    className="relative flex min-h-0 flex-col gap-5 overflow-y-auto lg:flex-1 border-t border-line p-4 text-[0.8125rem] lg:border-t-0 lg:border-l"
                                >
                                    {subPipeline.rail}
                                </aside>
                            </SidePanel>
                        )}
                    </div>
                </div>
            </TooltipProvider>

            <BlockPicker
                open={picker.open}
                kind={picker.kind}
                blocks={
                    subPipeline ? blocks.filter((block) => block.id !== subPipeline.flowId) : blocks
                }
                onOpenChange={(open) => setPicker((current) => ({ ...current, open }))}
                onPick={(block) => {
                    const node = newLibraryBlockNode(block, {
                        position: placeNew(),
                        title: uniqueTitleOf(block.name.replace(/[@.]/g, '')),
                    });
                    change((current) => addNode(current, node));
                    setPicker((current) => ({ ...current, open: false }));
                    announce(t('added', { name: node.title }));
                }}
            />

            <AlertDialog open={blocker.status === 'blocked'}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t('leave.title')}</AlertDialogTitle>
                        <AlertDialogDescription>{t('leave.text')}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel onClick={() => blocker.reset?.()}>
                            {t('leave.stay')}
                        </AlertDialogCancel>
                        <AlertDialogAction onClick={() => blocker.proceed?.()}>
                            {t('leave.leave')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </section>
    );
}

/**
 * The map's settings the schema refuses, by block (or for the whole map): a wire's problem is
 * its source block's, so that block is outlined; each says which setting and why.
 */
function schemaProblems(graph: PipelineGraph): EditorProblem[] {
    const parsed = PipelineGraph.safeParse(graph);
    if (parsed.success) return [];
    const seen = new Set<string>();
    return parsed.error.issues.flatMap((issue): EditorProblem[] => {
        const [list, index, ...rest] = issue.path;
        const nodeId =
            typeof index !== 'number'
                ? undefined
                : list === 'nodes'
                  ? graph.nodes[index]?.id
                  : list === 'edges'
                    ? graph.edges[index]?.source
                    : undefined;
        const field = [...(list === 'edges' ? ['wire'] : []), ...rest]
            .map((part) => (typeof part === 'number' ? String(part + 1) : String(part)))
            .join(' › ');
        const key = `${nodeId ?? ''}|${field}`;
        if (seen.has(key)) return [];
        seen.add(key);
        return [
            {
                code: 'invalidSettings',
                nodeId,
                ...(field ? { field } : {}),
                reason: issue.message,
                path: issue.path,
                ...(list === 'edges' && typeof index === 'number' && graph.edges[index]
                    ? { output: graph.edges[index].sourceOutput }
                    : {}),
            },
        ];
    });
}

/** The canvas's changes with the shift taken off each dragged block, so the graph keeps its place. */
function unshifted(
    changes: NodeChangeset<MapFlowNode>,
    shifts: ReadonlyMap<string, Shift>,
): NodeChangeset<MapFlowNode> {
    if (shifts.size === 0) return changes;
    return new NodeChangeset<MapFlowNode>(
        [...changes].map((one) => {
            const shift = one.type === 'position' ? shifts.get(one.id) : undefined;
            if (one.type !== 'position' || !one.position || shift === undefined) return one;
            return {
                ...one,
                position: { x: one.position.x - shift.x, y: one.position.y - shift.y },
            };
        }),
    );
}

/** An agent block with one more rule: on its first milestone, running the first block. */
function withNewRule(
    node: AgentNode,
    agents: ReadonlyMap<string, Agent>,
    blocks: readonly Block[],
): AgentNode {
    const agent = node.agentId === null ? undefined : agents.get(node.agentId);
    const milestone = [...(agent?.milestones ?? []), ...node.milestones][0];
    const block = blocks[0];
    if (milestone === undefined || block === undefined) return node;
    return {
        ...node,
        rules: [
            ...node.rules,
            {
                id: `rule_${Math.random().toString(36).slice(2, 10)}`,
                milestone: milestone.key,
                blockId: block.id,
                inputs: block.inputs.flatMap((input) =>
                    milestone.fields.some(({ name }) => name === input.name)
                        ? [{ name: input.name, value: `@milestone.${input.name}` }]
                        : [],
                ),
                retries: 0,
            },
        ],
    };
}

/**
 * "N changes from Ask AI — not saved yet": what the change did (folded list), whether the map
 * changed since Claude read it, what no longer fits, and Undo all.
 */
function AiChangeBanner({
    ref,
    applied,
    listOpen,
    onToggleList,
    onShow,
    onUndo,
}: {
    readonly ref: Ref<HTMLDivElement>;
    readonly applied: AppliedAiChange;
    readonly listOpen: boolean;
    readonly onToggleList: () => void;
    readonly onShow: (nodeId: string) => void;
    readonly onUndo: () => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const listId = useId();
    const { change, result, version } = applied;
    const moved = change.baseVersion !== null && change.baseVersion !== version;
    return (
        <div
            ref={ref}
            tabIndex={-1}
            role="region"
            aria-label={t('aiChange.region')}
            className="flex flex-col gap-2 rounded-box border border-info-line bg-info-bg px-4 py-3 text-info-text focus-visible:outline-2 focus-visible:outline-primary"
        >
            <div className="flex flex-wrap items-center gap-3">
                <Sparkles aria-hidden="true" className="size-4 flex-none" />
                <p className="min-w-0 flex-[1_1_20rem] text-foreground">
                    <strong>{t('aiChange.title', { count: result.notes.length })}</strong>{' '}
                    {t('aiChange.text')}
                </p>
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    aria-expanded={listOpen}
                    aria-controls={listId}
                    onClick={onToggleList}
                >
                    <ListChecks aria-hidden="true" />
                    {t('aiChange.review')}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={onUndo}>
                    <Undo2 aria-hidden="true" />
                    {t('aiChange.undoAll')}
                </Button>
            </div>
            {moved && (
                <p className="text-small text-foreground">
                    {t('aiChange.moved', { from: change.baseVersion, to: version })}
                </p>
            )}
            {result.errors.length > 0 && (
                <div className="text-small text-warn-text">
                    <p className="font-semibold">
                        {t('aiChange.notFit', { count: result.errors.length })}
                    </p>
                    <ul className="list-disc ps-5">
                        {result.errors.map(({ index, message }) => (
                            <li key={index}>{message}</li>
                        ))}
                    </ul>
                </div>
            )}
            <div id={listId} hidden={!listOpen}>
                <PipelineChangeList
                    notes={result.notes}
                    onShow={(nodeId) => {
                        if (result.graph.nodes.some(({ id }) => id === nodeId)) onShow(nodeId);
                    }}
                />
            </div>
        </div>
    );
}

/** What the outlines on the map mean while an Ask AI change is not saved. */
function ChangeLegend() {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    return (
        <div className="pointer-events-none absolute top-3 right-3 z-10 flex items-center gap-3 rounded-ctl border border-line bg-background px-3 py-1.5 text-small text-text-2">
            <span className="inline-flex items-center gap-1.5">
                <span
                    aria-hidden="true"
                    className="inline-block h-3 w-4 rounded-[3px] border-2 border-dashed border-ok-text"
                />
                {t('aiChange.legendNew')}
            </span>
            <span className="inline-flex items-center gap-1.5">
                <span
                    aria-hidden="true"
                    className="inline-block h-0 w-4 border-t-2 border-dashed border-warn-text"
                />
                {t('aiChange.legendChanged')}
            </span>
        </div>
    );
}
