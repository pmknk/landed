import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
    PipelineNodeKind,
    loopEdgeIds,
    type Agent,
    type Block,
    type NodeOutput,
    type PipelineCatalog,
    type PipelineNode,
    type RunEvent,
    type TicketDetail,
} from '@landed/contracts';
import { Alert, AlertDescription, TooltipProvider } from '@landed/design-system';
import { agentQueries, blockQueries } from '@landed/web-library';
import { useApiClient } from '@landed/web-shell';
import { ReactFlowProvider, useReactFlow, type NodeChangeset } from '@xyflow/react';
import { useCallback, useMemo, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { pipelineQueries } from '../../../entities/pipeline';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import {
    applyFlowChanges,
    flowNodes,
    initialEditor,
    type EditorState,
    type MapFlowNode,
} from '../model/editor-state';
import {
    MapContext,
    mapFlowsOf,
    type MapContextValue,
    type MapFlow,
    type MapTrail,
    type TrailSubTicket,
} from '../model/map-context';
import { useFileAgentSkills } from '../model/useFileAgentSkills';
import { MapCanvas } from './MapCanvas';
import { type MapWire } from './MapEdge';
import { cardWidth, openWidthOf } from './MapNode';
import { shiftsFor, type OpenBlock } from './open-shifts';
import { wiresOf } from './wires';

/** The wire colours the canvas, its ports and its legend read. */
const WIRE_VARIABLES = {
    '--wire-output': 'var(--bar-2)',
    '--wire-passed': 'var(--line-3)',
    '--wire-failed': 'color-mix(in oklab, var(--err) 55%, var(--bg))',
} as CSSProperties;

/** Ticket states in which no block is running any more. */
const FINISHED = new Set(['done', 'stopped']);

export interface TicketMapProps {
    readonly workspaceId: string;
    readonly projectId: string;
    readonly ticket: TicketDetail;
    /** A click on a block: the ticket page scrolls its timeline to the block's runs. */
    readonly onNodeClick: (nodeId: string) => void;
    /** A block's context menu (right click): true when the page handled it. */
    readonly onNodeContextMenu?: (nodeId: string) => boolean;
}

/**
 * A ticket's pipeline as it started, drawn read-only with the pipeline map: the blocks it ran
 * and the wires it followed stand out, the block it is on pulses, blocks whose run failed are
 * red, the wires that go back count how often it went back ("1 of 2"), and blocks it never
 * reached are dimmed. A click on a block shows its runs. A flow block opens in place to show
 * the way through it; the flow the ticket is in now is opened from the start. When the
 * project's pipeline changed since, a note says so, with a link to it.
 */
export function TicketMap(props: TicketMapProps) {
    const api = useApiClient();
    const agents = useQuery(agentQueries.list(api, props.workspaceId));
    const blocks = useQuery(blockQueries.list(api, props.workspaceId));
    if (!agents.data || !blocks.data) {
        return <span aria-hidden="true" className="m-skel h-[30rem] w-full rounded-box" />;
    }
    return (
        <ReactFlowProvider>
            <LoadedTicketMap {...props} agents={agents.data.agents} blocks={blocks.data.blocks} />
        </ReactFlowProvider>
    );
}

function LoadedTicketMap({
    workspaceId,
    projectId,
    ticket,
    onNodeClick,
    onNodeContextMenu,
    agents,
    blocks,
}: TicketMapProps & {
    readonly agents: readonly Agent[];
    readonly blocks: readonly Block[];
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const api = useApiClient();
    // The pipeline the ticket runs, as it is now; a task or a deleted pipeline reads nothing.
    const pipeline = useQuery({
        ...pipelineQueries.one(api, workspaceId, projectId, ticket.pipelineId ?? ''),
        enabled: ticket.pipelineId !== null,
        retry: false,
    });
    const graph = ticket.graph;
    const [state, setState] = useState<EditorState>(() => initialEditor(graph));
    const flow = useReactFlow<MapFlowNode, MapWire>();

    const catalog = useMemo<PipelineCatalog>(
        () => ({
            agentIds: new Set(agents.map(({ id }) => id)),
            blocks: new Map(blocks.map((block) => [block.id, block])),
            agents: new Map(agents.map((agent) => [agent.id, agent])),
        }),
        [agents, blocks],
    );
    // The outputs as the ticket started with them, not as the library has them now.
    const outputsOf = useCallback(
        (node: PipelineNode): NodeOutput[] =>
            ticket.nodes
                .find(({ id }) => id === node.id)
                ?.outputs.map((output) => ({ ...output })) ?? [],
        [ticket.nodes],
    );
    const loops = useMemo(() => loopEdgeIds(graph), [graph]);
    const trail = useMemo<MapTrail>(() => trailOf(ticket, onNodeClick), [ticket, onNodeClick]);

    // The flows as the ticket started with them; one deleted since is read from the library.
    const flows = useMemo(() => {
        const byId = new Map<string, MapFlow>(mapFlowsOf(blocks));
        for (const one of ticket.flows) {
            byId.set(one.blockId, {
                id: one.blockId,
                name: one.name,
                graph: one.graph,
                outputLabels: new Map(one.outputs.map(({ key, label }) => [key, label])),
            });
        }
        return byId;
    }, [blocks, ticket.flows]);
    const flowOf = useCallback((blockId: string) => flows.get(blockId), [flows]);

    // The flow block opened in place: at first, the one the ticket is in now.
    const [open, setOpen] = useState<OpenBlock | null>(() => {
        const current = trail.current;
        const top = current?.includes('/') ? current.slice(0, current.indexOf('/')) : null;
        const node = graph.nodes.find(({ id }) => id === top);
        if (node === undefined || node.kind !== PipelineNodeKind.enum.block) return null;
        return {
            id: node.id,
            width: cardWidth(node, outputsOf(node).length),
            height: 112,
        };
    });
    const toggleOpen = useCallback(
        (id: string) => {
            setOpen((current) => {
                if (current?.id === id) return null;
                const measured = flow.getNode(id)?.measured;
                return { id, width: measured?.width ?? 240, height: measured?.height ?? 112 };
            });
        },
        [flow],
    );
    const openNode = open === null ? undefined : graph.nodes.find(({ id }) => id === open.id);
    const openWidth =
        openNode === undefined || openNode.kind !== PipelineNodeKind.enum.block
            ? null
            : openWidthOf(openNode, flowOf);
    const shifts = useMemo(
        () => shiftsFor(open, openWidth, graph, state.flow),
        [open, openWidth, graph, state.flow],
    );

    const fileAgentSkills = useFileAgentSkills(workspaceId);
    const mapContext = useMemo<MapContextValue>(
        () => ({
            graph,
            catalog,
            agents: new Map(agents.map((agent) => [agent.id, agent])),
            blocks: catalog.blocks as ReadonlyMap<string, Block>,
            loops,
            problems: new Map(),
            outputsOf,
            readOnly: true,
            trail,
            fileAgentSkills,
            flowOf,
            openId: open?.id ?? null,
            onToggleOpen: (id: string) => {
                const node = graph.nodes.find((one) => one.id === id);
                // Only flow blocks open on a ticket's map.
                if (node?.kind === PipelineNodeKind.enum.block) toggleOpen(id);
            },
        }),
        [
            graph,
            catalog,
            agents,
            loops,
            outputsOf,
            trail,
            fileAgentSkills,
            flowOf,
            open,
            toggleOpen,
        ],
    );
    const nodes = useMemo(
        () =>
            flowNodes(state).map((node) => {
                const one = graph.nodes.find(({ id }) => id === node.id);
                const title = one && 'title' in one ? one.title : node.id;
                const shift = shifts.get(node.id);
                return {
                    ...node,
                    ariaLabel: t('ticketMap.nodeLabel', { name: title }),
                    position: shift
                        ? { x: node.position.x + shift.x, y: node.position.y + shift.y }
                        : node.position,
                };
            }),
        [state, graph, t, shifts],
    );
    const edges = useMemo(
        () => wiresOf(state, outputsOf, loops, (node) => (node.id === open?.id ? openWidth : null)),
        [state, outputsOf, loops, open, openWidth],
    );
    const newer = pipeline.data && pipeline.data.version > ticket.pipelineVersion;

    return (
        <div className="flex flex-col gap-3">
            {newer && pipeline.data && (
                <Alert variant="info">
                    <AlertDescription>
                        {t('ticketMap.newer', {
                            ticket: ticket.pipelineVersion,
                            project: pipeline.data.version,
                        })}{' '}
                        <Link
                            to="/projects/$projectId/pipelines/$pipelineId"
                            params={{ projectId, pipelineId: pipeline.data.id }}
                            className="text-link underline underline-offset-3"
                        >
                            {t('ticketMap.openPipeline')}
                        </Link>
                    </AlertDescription>
                </Alert>
            )}
            <TooltipProvider>
                <div
                    style={WIRE_VARIABLES}
                    className={`@container relative overflow-hidden rounded-[14px] border border-line bg-background ${open === null ? 'h-[30rem]' : 'h-[40rem]'}`}
                >
                    <MapContext.Provider value={mapContext}>
                        <MapCanvas
                            nodes={nodes}
                            edges={edges}
                            readOnly
                            onNodesChange={(changes: NodeChangeset<MapFlowNode>) => {
                                for (const change of changes) {
                                    if (change.type === 'select' && change.selected) {
                                        onNodeClick(change.id);
                                    }
                                }
                                setState((current) => applyFlowChanges(current, changes));
                            }}
                            onConnect={() => undefined}
                            isValidConnection={() => false}
                            onSelect={(id) => {
                                if (id !== null) onNodeClick(id);
                            }}
                            {...(onNodeContextMenu === undefined ? {} : { onNodeContextMenu })}
                        />
                    </MapContext.Provider>
                </div>
            </TooltipProvider>
        </div>
    );
}

/** The skills each block's last run had, from its `skills` event. */
function skillsOf(
    runs: Iterable<TicketDetail['runs'][number]>,
): Map<string, Extract<RunEvent, { type: 'skills' }>> {
    const skills = new Map<string, Extract<RunEvent, { type: 'skills' }>>();
    for (const run of runs) {
        for (const event of run.events) {
            if (event.type === 'skills') skills.set(run.nodeId, event);
        }
    }
    return skills;
}

/** Where the ticket has been on its map, from its runs and its loops. */
function trailOf(ticket: TicketDetail, onNodeClick: (nodeId: string) => void): MapTrail {
    const visited = new Set(ticket.runs.map(({ nodeId }) => nodeId));
    const taken = new Set<string>();
    const lastRun = new Map<string, TicketDetail['runs'][number]>();
    const outputs = new Map<string, string>();
    for (const run of ticket.runs) {
        lastRun.set(run.nodeId, run);
        if (run.output !== null) outputs.set(run.nodeId, run.output);
        if (run.output === null) continue;
        const edge = ticket.graph.edges.find(
            (one) => one.source === run.nodeId && one.sourceOutput === run.output,
        );
        if (edge) taken.add(edge.id);
    }
    const failed = new Set(
        [...lastRun.values()]
            .filter(({ status }) => status === 'failed' || status === 'stuck')
            .map(({ nodeId }) => nodeId),
    );
    return {
        visited,
        current: FINISHED.has(ticket.status) ? null : ticket.currentNodeId,
        failed,
        taken,
        outputs,
        loopCounts: new Map(ticket.loops.map((loop) => [loop.edgeId, loop.count])),
        skills: skillsOf(lastRun.values()),
        subTickets: subTicketsOf(ticket, lastRun.values()),
        onNodeClick,
    };
}

/** Each Wait on sub-tickets' sub-tickets, live from the ticket's own list. */
function subTicketsOf(
    ticket: TicketDetail,
    runs: Iterable<TicketDetail['runs'][number]>,
): Map<string, TrailSubTicket[]> {
    const byNode = new Map<string, TrailSubTicket[]>();
    for (const run of runs) {
        if (run.wait?.mode !== 'subTickets') continue;
        const node = ticket.graph.nodes.find(({ id }) => id === run.nodeId);
        const from = node?.kind === PipelineNodeKind.enum.wait ? node.subTicketsFrom : null;
        byNode.set(
            run.nodeId,
            ticket.subTickets
                .filter(
                    (sub) =>
                        sub.status !== 'draft' && (from === null || sub.createdByNodeId === from),
                )
                .map(({ key, title, status }) => ({ key, title, status })),
        );
    }
    return byNode;
}
