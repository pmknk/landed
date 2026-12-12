import {
    Background,
    Panel,
    ReactFlow,
    useReactFlow,
    useViewport,
    type Connection,
    type IsValidConnection,
    type NodeChangeset,
} from '@xyflow/react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import { MAP_NODE_TYPE, type MapFlowNode } from '../model/editor-state';
import { MAP_EDGE_TYPE, MapEdge, type MapWire } from './MapEdge';
import { MapNode } from './MapNode';

const NODE_TYPES = { [MAP_NODE_TYPE]: MapNode };
const EDGE_TYPES = { [MAP_EDGE_TYPE]: MapEdge };

/** The zoom the map opens at, at most: 100%, as in the design. */
const FIT_VIEW = { padding: 32, maxZoom: 1 } as const;
/** A map with only its entry point: at 100%, centred near the top, room below for blocks. */
const FIT_LONE_VIEW = {
    padding: { top: '48px', bottom: '80%', x: '10%' },
    maxZoom: 1,
    minZoom: 1,
} as const;

export interface MapCanvasProps {
    readonly nodes: MapFlowNode[];
    readonly edges: MapWire[];
    readonly readOnly: boolean;
    readonly onNodesChange: (changes: NodeChangeset<MapFlowNode>) => void;
    /** A wire drawn from an output's port to a block. */
    readonly onConnect: (source: string, output: string, target: string) => void;
    readonly isValidConnection: (source: string, target: string) => boolean;
    /** A wire's end dragged to another output or block. */
    readonly onReconnect?: (edgeId: string, source: string, output: string, target: string) => void;
    readonly onSelect: (nodeId: string | null) => void;
    /** A hint on the canvas, under the blocks (e.g. on a map with only its entry point). */
    readonly hint?: string | null;
    /**
     * A block's context menu (right click): true when the page handled it (its own menu or
     * dialog), so the browser's menu does not open.
     */
    readonly onNodeContextMenu?: (nodeId: string) => boolean;
}

/**
 * The map: blocks on a dotted background, dragged to move, wired by dragging from an output's
 * port to a block; a click on a wire opens its source block. A wire's ends drag to another
 * output or block, and its middle drags to move its route. The zoom controls (− 100% + Fit)
 * sit bottom left and the legend bottom right, as in the design.
 */
export function MapCanvas({
    nodes,
    edges,
    readOnly,
    onNodesChange,
    onConnect,
    isValidConnection,
    onReconnect,
    onSelect,
    hint = null,
    onNodeContextMenu,
}: MapCanvasProps) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const valid: IsValidConnection<MapWire> = (connection) =>
        isValidConnection(connection.source, connection.target);
    return (
        <ReactFlow<MapFlowNode, MapWire>
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onNodesChange={onNodesChange}
            onConnect={(connection: Connection) => {
                if (connection.sourceHandle) {
                    onConnect(connection.source, connection.sourceHandle, connection.target);
                }
            }}
            isValidConnection={valid}
            edgesReconnectable={!readOnly && onReconnect !== undefined}
            reconnectRadius={12}
            onReconnect={(old, connection: Connection) => {
                if (connection.sourceHandle && onReconnect) {
                    onReconnect(
                        old.id,
                        connection.source,
                        connection.sourceHandle,
                        connection.target,
                    );
                }
            }}
            onEdgeClick={(_, edge) => onSelect(edge.source)}
            {...(onNodeContextMenu === undefined
                ? {}
                : {
                      onNodeContextMenu: (event, node) => {
                          if (onNodeContextMenu(node.id)) event.preventDefault();
                      },
                  })}
            onPaneClick={() => onSelect(null)}
            nodesDraggable={!readOnly}
            nodesConnectable={!readOnly}
            edgesFocusable={false}
            deleteKeyCode={null}
            multiSelectionKeyCode={null}
            selectionKeyCode={null}
            minZoom={0.3}
            maxZoom={1.6}
            fitView
            fitViewOptions={nodes.length === 1 ? FIT_LONE_VIEW : FIT_VIEW}
            proOptions={{ hideAttribution: true }}
            aria-label={t('map.label')}
            className="pipeline-map"
        >
            <Background gap={20} size={1.3} color="var(--line-2)" bgColor="var(--surface)" />
            {hint !== null && (
                <Panel position="top-center" className="pointer-events-none !mt-44">
                    <p className="max-w-80 rounded-box border border-dashed border-line-3 bg-background/90 px-4 py-3 text-center text-small text-text-2">
                        {hint}
                    </p>
                </Panel>
            )}
            <Panel position="bottom-left" className="!m-3">
                <ZoomControls />
            </Panel>
            {/* On a narrow map (a wide settings panel beside it) the legend gives way to the zoom. */}
            <Panel position="bottom-right" className="!m-3 hidden @[32rem]:block">
                <Legend />
            </Panel>
        </ReactFlow>
    );
}

const PANEL =
    'flex items-center rounded-[10px] border border-line bg-background text-[0.75rem] shadow-[0_1px_2px_#0f10110f,0_6px_16px_-4px_#0f101114]';
const ZOOM_BUTTON =
    'inline-flex h-6.5 min-w-6.5 items-center justify-center rounded-[7px] px-1.5 hover:bg-surface focus-visible:shadow-focus focus-visible:outline-none';

/** − 100% + | Fit. */
function ZoomControls() {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const { zoomIn, zoomOut, fitView } = useReactFlow();
    const { zoom } = useViewport();
    return (
        <div
            role="group"
            aria-label={t('zoom.label')}
            className={`${PANEL} gap-0.5 p-[3px] text-text-2`}
        >
            <button
                type="button"
                aria-label={t('zoom.out')}
                className={ZOOM_BUTTON}
                onClick={() => void zoomOut({ duration: 150 })}
            >
                −
            </button>
            <span aria-live="polite" className="w-10 text-center tabular-nums">
                {Math.round(zoom * 100)}%
            </span>
            <button
                type="button"
                aria-label={t('zoom.in')}
                className={ZOOM_BUTTON}
                onClick={() => void zoomIn({ duration: 150 })}
            >
                +
            </button>
            <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-line" />
            <button
                type="button"
                className={ZOOM_BUTTON}
                onClick={() => void fitView({ ...FIT_VIEW, duration: 200 })}
            >
                {t('zoom.fit')}
            </button>
        </div>
    );
}

/** output · passed · failed · goes back. */
function Legend() {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const dot = (color: string) => (
        <span aria-hidden="true" className="size-2 rounded-full" style={{ background: color }} />
    );
    return (
        <ul
            aria-label={t('legend.label')}
            className={`${PANEL} gap-3 px-2.5 py-1.5 text-muted-foreground`}
        >
            <li className="inline-flex items-center gap-1.5">
                {dot('var(--wire-output)')}
                {t('legend.output')}
            </li>
            <li className="inline-flex items-center gap-1.5">
                {dot('var(--wire-passed)')}
                {t('legend.passed')}
            </li>
            <li className="inline-flex items-center gap-1.5">
                {dot('var(--wire-failed)')}
                {t('legend.failed')}
            </li>
            <li className="inline-flex items-center gap-1.5">
                <span
                    aria-hidden="true"
                    className="w-3.5 border-t-[1.5px] border-dashed border-[var(--wire-output)]"
                />
                {t('legend.goesBack')}
            </li>
        </ul>
    );
}
