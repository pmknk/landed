import {
    ChangeMark,
    PipelineNodeKind,
    StartTrigger,
    agentNodeRules,
    nodeTitle,
    type NodeOutput,
    type PipelineGraph,
    type PipelineNode,
    type BlockKind,
    type PipelineOutputTone,
} from '@landed/contracts';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import {
    allowedToolCount,
    subPipelineBlockCount,
    useWorkspaceMcpServers,
} from '@landed/web-library';
import { Handle, Position, useUpdateNodeInternals, type NodeProps } from '@xyflow/react';
import { BookOpen, CircleAlert, Maximize2, TerminalSquare } from 'lucide-react';
import { memo, useEffect, useId, type CSSProperties, type ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { NODE_LOOK, type NodeLook } from '../../../shared/config/node-look';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import { useMap, type MapContextValue } from '../model/map-context';
import type { MapSkill } from '../model/useFileAgentSkills';
import type { MapFlowNode } from '../model/editor-state';
import { MapAgentOpen, OPEN_AGENT_WIDTH, openPortLeft } from './MapAgentOpen';
import { MapFlowOpen, flowOpenWidth } from './MapFlowOpen';

/**
 * How wide a block is while it is opened in place: an agent block's fixed width, a flow
 * block's by its flow's map; null for a block that cannot be opened.
 */
export function openWidthOf(node: PipelineNode, flowOf: MapContextValue['flowOf']): number | null {
    if (node.kind === PipelineNodeKind.enum.agent) return OPEN_AGENT_WIDTH;
    if (node.kind === PipelineNodeKind.enum.block && node.blockId !== null) {
        const flow = flowOf?.(node.blockId);
        return flow === undefined ? null : flowOpenWidth(flow.graph);
    }
    return null;
}

/** A block's card width on the map, in map units; `openWidth` while it is opened. */
export function cardWidth(
    node: PipelineNode,
    outputs: number,
    openWidth: number | null = null,
): number {
    if (openWidth !== null) return openWidth;
    switch (node.kind) {
        case PipelineNodeKind.enum.start:
            return 220;
        case PipelineNodeKind.enum.done:
            return 110;
        case PipelineNodeKind.enum.input:
            return 220;
        case PipelineNodeKind.enum.output:
            return 190;
        case PipelineNodeKind.enum.agent:
            return Math.max(320, outputs * 130);
        default:
            return Math.max(240, outputs * 120);
    }
}

/** What each tone's label and port look like. */
const TONE: Record<PipelineOutputTone, { readonly label: string; readonly port: string }> = {
    output: { label: 'text-info-text', port: 'var(--wire-output)' },
    passed: { label: 'text-ok-text', port: 'var(--wire-passed)' },
    failed: { label: 'text-err-text', port: 'var(--wire-failed)' },
};

/** The look of a block on the map. */
export function lookOf(node: PipelineNode, blockKind: BlockKind | undefined): NodeLook {
    if (node.kind === PipelineNodeKind.enum.block) {
        return node.blockId === null ? 'subpipeline' : (blockKind ?? 'script');
    }
    // An agent with a tests permission that runs or writes tests looks like its preset.
    if (node.kind === PipelineNodeKind.enum.agent && node.tests !== undefined) {
        if (node.tests.run !== null) return 'runTests';
        if (node.tests.writes) return 'writeTests';
    }
    return node.kind;
}

/** The share of a card's width at which output `index` of `count` sits. */
const portLeft = (index: number, count: number): string => `${((index + 0.5) / count) * 100}%`;

const TARGET_HANDLE =
    '!size-2 !min-h-0 !min-w-0 !rounded-full !border-[1.5px] !border-line-3 !bg-background';
const SIDE_HANDLE = '!size-1.5 !min-h-0 !min-w-0 !border-0 !bg-transparent';

/**
 * One block of the map, drawn as in the design: its tile, kind and title, what an agent may
 * call, and its outputs as ports along the bottom, each with "stops" while no wire leaves it.
 * The entry point ("When") is a small card with its trigger; Done is a pill. A block with problems is outlined in red.
 */
export const MapNode = memo(function MapNode({ id, selected }: NodeProps<MapFlowNode>) {
    const map = useMap();
    const node = map.graph.nodes.find((one) => one.id === id);
    const outputs = node === undefined ? [] : map.outputsOf(node);
    // A port's handle id is its output's key. When a key changes (an output is renamed) the card
    // keeps its size, so React Flow would keep the old handles and drop the wire: measure again.
    const updateNodeInternals = useUpdateNodeInternals();
    const portKeys = outputs.map(({ key }) => key).join('\n');
    useEffect(() => {
        updateNodeInternals(id);
    }, [id, portKeys, updateNodeInternals]);
    if (node === undefined) return null;
    const wired = new Set(
        map.graph.edges.filter((edge) => edge.source === id).map((edge) => edge.sourceOutput),
    );
    const problems = map.problems.get(id) ?? [];
    const openWidth = map.openId === id ? openWidthOf(node, map.flowOf) : null;
    const open = openWidth !== null;
    const flow =
        open && node.kind === PipelineNodeKind.enum.block && node.blockId !== null
            ? map.flowOf?.(node.blockId)
            : undefined;
    const width = cardWidth(node, outputs.length, openWidth);
    const trail = map.trail;
    const trailState: TrailState | undefined =
        trail === undefined
            ? undefined
            : trail.current !== null && (trail.current === id || trail.current.startsWith(`${id}/`))
              ? 'current'
              : trail.failed.has(id)
                ? 'failed'
                : trail.visited.has(id)
                  ? 'visited'
                  : 'unreached';

    return (
        <div
            className={`relative ${trailState === 'unreached' ? 'opacity-40 saturate-50' : ''}`}
            style={{ width }}
            data-trail={trailState}
        >
            {node.kind !== PipelineNodeKind.enum.start &&
                node.kind !== PipelineNodeKind.enum.input && <TargetHandles />}
            {node.kind === PipelineNodeKind.enum.start ? (
                <EntryCard
                    node={node}
                    selected={selected}
                    invalid={problems.length > 0}
                    trail={trailState}
                />
            ) : node.kind === PipelineNodeKind.enum.input ? (
                <InputPill selected={selected} invalid={problems.length > 0} />
            ) : node.kind === PipelineNodeKind.enum.output ? (
                <OutputPill
                    label={map.subOutputLabels?.get(node.output) ?? node.output}
                    selected={selected}
                    invalid={problems.length > 0}
                />
            ) : node.kind === PipelineNodeKind.enum.done ? (
                <DonePill selected={selected} invalid={problems.length > 0} />
            ) : open && node.kind === PipelineNodeKind.enum.agent ? (
                <MapAgentOpen
                    node={node}
                    outputs={outputs}
                    selected={selected}
                    invalid={problems.length > 0}
                />
            ) : flow !== undefined && node.kind === PipelineNodeKind.enum.block ? (
                <MapFlowOpen
                    nodeId={node.id}
                    title={node.title}
                    flow={flow}
                    outputs={outputs}
                    selected={selected}
                    invalid={problems.length > 0}
                    current={trailState === 'current'}
                />
            ) : (
                <Card
                    node={node}
                    outputs={outputs}
                    selected={selected}
                    invalid={problems.length > 0}
                    trail={trailState}
                />
            )}
            {outputs.map((output, index) => (
                <Port
                    key={output.key}
                    output={output}
                    left={
                        open && node.kind === PipelineNodeKind.enum.agent
                            ? openPortLeft(index, outputs.length)
                            : portLeft(index, outputs.length)
                    }
                    wired={wired.has(output.key)}
                    showStops={
                        node.kind !== PipelineNodeKind.enum.start &&
                        node.kind !== PipelineNodeKind.enum.input
                    }
                    connectable={!map.readOnly}
                />
            ))}
            {problems.length > 0 && <ProblemBadge problems={problems} />}
            {map.changeMarks?.nodes[id] !== undefined && (
                <ChangeOutline mark={map.changeMarks.nodes[id]} />
            )}
        </div>
    );
});

/** A block an Ask AI change added (green, "New") or changed (amber), not saved yet. */
function ChangeOutline({ mark }: { readonly mark: ChangeMark }) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const added = mark === ChangeMark.New;
    return (
        <>
            <span
                aria-hidden="true"
                className={`pointer-events-none absolute -inset-1.5 rounded-[15px] border-2 border-dashed ${
                    added ? 'border-ok-text' : 'border-warn-text'
                }`}
            />
            <span
                className={`pointer-events-none absolute -top-3 right-2 inline-flex h-5 items-center rounded-full px-2 text-[0.625rem] font-bold tracking-[0.06em] uppercase ${
                    added ? 'bg-ok-text text-background' : 'bg-warn-text text-background'
                }`}
            >
                {added ? t('aiChange.newTag') : t('aiChange.changedTag')}
            </span>
        </>
    );
}

/** Where a ticket's way through the map left a block. */
type TrailState = 'current' | 'failed' | 'visited' | 'unreached';

const TRAIL_BORDER: Record<TrailState, string> = {
    current:
        'border-primary outline-2 outline-offset-2 outline-primary motion-safe:animate-[landed-pulse_1.8s_ease-out_infinite]',
    failed: 'border-err shadow-[0_0_0_3px_color-mix(in_oklab,var(--err)_18%,transparent)]',
    visited:
        'border-[color-mix(in_oklab,var(--primary)_55%,var(--line))] shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_10%,transparent)]',
    unreached: 'border-line',
};

/** Where wires come in: the top, and each side for wires that go back. */
function TargetHandles() {
    const { readOnly } = useMap();
    return (
        <>
            <Handle
                type="target"
                id="in"
                position={Position.Top}
                isConnectable={!readOnly}
                className={TARGET_HANDLE}
            />
            <Handle
                type="target"
                id="in-left"
                position={Position.Left}
                isConnectable={false}
                style={{ top: 24 }}
                className={SIDE_HANDLE}
            />
            <Handle
                type="target"
                id="in-right"
                position={Position.Right}
                isConnectable={false}
                style={{ top: 24 }}
                className={SIDE_HANDLE}
            />
        </>
    );
}

/** One output's port at the bottom of the card, and "stops" under it while it is not wired. */
function Port({
    output,
    left,
    wired,
    showStops,
    connectable,
}: {
    readonly output: NodeOutput;
    readonly left: string;
    readonly wired: boolean;
    readonly showStops: boolean;
    readonly connectable: boolean;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const color = TONE[output.tone].port;
    const style: CSSProperties = { left, background: color, boxShadow: `0 0 0 1px ${color}` };
    return (
        <>
            <Handle
                type="source"
                id={output.key}
                position={Position.Bottom}
                isConnectable={connectable}
                style={style}
                className="!size-2.5 !min-h-0 !min-w-0 !rounded-full !border-2 !border-background"
            />
            {showStops && !wired && (
                <span
                    aria-hidden="true"
                    style={{ left }}
                    className="pointer-events-none absolute top-[calc(100%+7px)] ms-2 text-[0.6875rem] leading-3.5 whitespace-nowrap text-faint"
                >
                    {t('map.stops')}
                </span>
            )}
        </>
    );
}

/** The triggers the entry point offers; only "Ticket created" works for now. */
const SOON_TRIGGERS = ['labelAdded', 'jira'] as const;

/**
 * The entry point: "When" and what starts a ticket, a select with "Ticket created" (the one
 * trigger for now; the others are listed as coming soon). Read-only, it says the trigger.
 */
function EntryCard({
    node,
    selected,
    invalid,
    trail,
}: {
    readonly node: Extract<PipelineNode, { kind: 'start' }>;
    readonly selected: boolean;
    readonly invalid: boolean;
    readonly trail?: TrailState | undefined;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const map = useMap();
    const labelId = useId();
    const Icon = NODE_LOOK.start.icon;
    const trigger = node.trigger ?? StartTrigger.enum.ticketCreated;
    const border = trail
        ? TRAIL_BORDER[trail]
        : invalid
          ? 'border-err shadow-[0_0_0_3px_color-mix(in_oklab,var(--err)_14%,transparent)]'
          : selected
            ? 'border-primary shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_16%,transparent),0_6px_16px_-4px_#0f10111a]'
            : 'border-[color-mix(in_oklab,var(--primary)_45%,var(--line))] shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_10%,transparent),0_6px_16px_-4px_#0f101114]';
    const editable = !map.readOnly && map.onStartTrigger !== undefined;
    return (
        <div
            className={`flex cursor-pointer flex-col gap-2 rounded-[12px] border bg-background px-3 pt-2.5 pb-3 ${border}`}
        >
            <span className="flex items-center gap-2">
                <span
                    aria-hidden="true"
                    className={`inline-flex size-6 flex-none items-center justify-center rounded-[7px] ${NODE_LOOK.start.tile}`}
                >
                    <Icon className="size-3.5" strokeWidth={1.9} />
                </span>
                <span id={labelId} className="text-[0.875rem] leading-5 font-semibold">
                    {t('map.when')}
                </span>
            </span>
            {editable ? (
                <Select
                    value={trigger}
                    onValueChange={(value) => {
                        const parsed = StartTrigger.safeParse(value);
                        if (parsed.success) map.onStartTrigger?.(parsed.data);
                    }}
                >
                    <SelectTrigger
                        inputSize="sm"
                        aria-labelledby={labelId}
                        aria-description={t('map.whenLabel')}
                        className="nodrag nopan"
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {StartTrigger.options.map((option) => (
                            <SelectItem key={option} value={option}>
                                {t(`map.trigger.${option}`)}
                            </SelectItem>
                        ))}
                        {SOON_TRIGGERS.map((option) => (
                            <SelectItem key={option} value={option} disabled>
                                <span className="inline-flex items-center gap-2">
                                    {t(`map.trigger.${option}`)}
                                    <span className="rounded-full bg-muted-bg px-1.5 text-[0.6875rem] font-medium text-muted-foreground">
                                        {t('map.soon')}
                                    </span>
                                </span>
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            ) : (
                <span className="flex h-7 items-center rounded-ctl border border-line bg-surface px-2.5 text-small text-text-2">
                    {t(`map.trigger.${trigger}`)}
                </span>
            )}
        </div>
    );
}

function DonePill({
    selected,
    invalid,
}: {
    readonly selected: boolean;
    readonly invalid: boolean;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const Icon = NODE_LOOK.done.icon;
    return (
        <div
            className={`flex h-9 items-center justify-center gap-1.5 rounded-full border bg-ok-bg text-[0.8125rem] font-semibold text-ok-text ${
                invalid ? 'border-err' : 'border-ok-line'
            } ${selected ? 'shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_16%,transparent)] outline-1 outline-primary' : ''}`}
        >
            <Icon aria-hidden="true" className="size-4" strokeWidth={2} />
            {t('map.done')}
        </div>
    );
}

/** A sub-pipeline's Input node: "Input · <its inputs>". */
function InputPill({
    selected,
    invalid,
}: {
    readonly selected: boolean;
    readonly invalid: boolean;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const map = useMap();
    const Icon = NODE_LOOK.input.icon;
    const names = map.catalog.inputNames ?? [];
    return (
        <div
            className={`flex h-10 items-center justify-center gap-1.5 rounded-full border bg-info-bg px-3 text-[0.8125rem] font-semibold text-info-text ${
                invalid ? 'border-err' : 'border-info-line'
            } ${selected ? 'outline-2 outline-offset-2 outline-primary' : ''}`}
        >
            <Icon aria-hidden="true" className="size-3.5 flex-none" strokeWidth={2} />
            <span className="truncate">
                {names.length > 0
                    ? t('map.inputNamed', { names: names.join(', ') })
                    : t('map.input')}
            </span>
        </div>
    );
}

/** A sub-pipeline's Output node: "Output · <label>". */
function OutputPill({
    label,
    selected,
    invalid,
}: {
    readonly label: string;
    readonly selected: boolean;
    readonly invalid: boolean;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const Icon = NODE_LOOK.output.icon;
    return (
        <div
            className={`flex h-9 items-center justify-center gap-1.5 rounded-full border bg-ok-bg px-3 text-[0.8125rem] font-semibold text-ok-text ${
                invalid ? 'border-err' : 'border-ok-line'
            } ${selected ? 'shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_16%,transparent)] outline-1 outline-primary' : ''}`}
        >
            <Icon aria-hidden="true" className="size-3.5 flex-none" strokeWidth={2} />
            <span className="truncate">{t('map.outputNamed', { name: label })}</span>
        </div>
    );
}

/** An agent, person, library block or condition: header, its extra line, then its outputs. */
function Card({
    node,
    outputs,
    selected,
    invalid,
    trail,
}: {
    readonly node: PipelineNode;
    readonly outputs: readonly NodeOutput[];
    readonly selected: boolean;
    readonly invalid: boolean;
    readonly trail?: TrailState | undefined;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const map = useMap();
    const block =
        node.kind === PipelineNodeKind.enum.block && node.blockId !== null
            ? map.blocks.get(node.blockId)
            : undefined;
    const look = NODE_LOOK[lookOf(node, block?.kind)];
    const Icon = look.icon;
    const title = 'title' in node ? node.title : '';
    const border = trail
        ? TRAIL_BORDER[trail]
        : invalid
          ? 'border-err shadow-[0_0_0_3px_color-mix(in_oklab,var(--err)_14%,transparent)]'
          : selected
            ? 'border-primary shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_16%,transparent),0_6px_16px_-4px_#0f10111a]'
            : 'border-line shadow-[0_1px_2px_#0f10110f,0_6px_16px_-4px_#0f101114]';

    const stacked =
        node.kind === PipelineNodeKind.enum.block &&
        (node.blockId === null || block?.kind === 'subpipeline');
    const card = (
        <div
            className={`relative flex cursor-pointer flex-col overflow-hidden rounded-[12px] border bg-background ${border}`}
        >
            <div className="flex min-h-[46px] items-center gap-2.5 px-3 pt-2 pb-1.5">
                <span
                    aria-hidden="true"
                    className={`inline-flex size-7.5 flex-none items-center justify-center rounded-[8px] ${look.tile}`}
                >
                    <Icon className="size-4" strokeWidth={1.8} />
                </span>
                <span className="flex min-w-0 flex-col leading-4">
                    <Eyebrow node={node} className={look.eyebrow} />
                    <span className="truncate text-[0.875rem] leading-5 font-semibold">
                        {title}
                    </span>
                    {node.kind === PipelineNodeKind.enum.condition && node.expression && (
                        <span className="truncate font-mono text-[0.6875rem] leading-4 text-text-2">
                            {node.expression}
                        </span>
                    )}
                </span>
            </div>
            {(node.kind === PipelineNodeKind.enum.push ||
                node.kind === PipelineNodeKind.enum.wait) && <BuiltInSummary node={node} />}
            {node.kind === PipelineNodeKind.enum.agent && <Calls node={node} />}
            {node.kind === PipelineNodeKind.enum.agent && <AgentSummary node={node} />}
            {node.kind === PipelineNodeKind.enum.block && block?.kind === 'subpipeline' && (
                <FlowSummary node={node} />
            )}
            <div className="mt-auto flex h-7.5 border-t border-line bg-surface">
                {outputs.map((output) => (
                    <span
                        key={output.key}
                        className={`flex min-w-0 flex-1 items-center justify-center gap-1 px-1 text-[0.6875rem] font-semibold whitespace-nowrap ${TONE[output.tone].label}`}
                    >
                        <span
                            aria-hidden="true"
                            className="size-1.5 flex-none rounded-full bg-current"
                        />
                        <span className="truncate">{output.label}</span>
                    </span>
                ))}
                {outputs.length === 0 && (
                    <span className="flex flex-1 items-center justify-center text-[0.6875rem] text-faint">
                        {t('map.noOutputs')}
                    </span>
                )}
            </div>
        </div>
    );
    if (!stacked) return card;
    // A flow is drawn as a stack: two cards peek out behind it.
    return (
        <div className="relative">
            <span
                aria-hidden="true"
                className="absolute inset-x-4 -bottom-3 h-full rounded-[12px] border border-line-3 bg-surface"
            />
            <span
                aria-hidden="true"
                className="absolute inset-x-2 -bottom-1.5 h-full rounded-[12px] border border-line-3 bg-background"
            />
            {card}
        </div>
    );
}

/** The small capitals above a title: what the block is, and its agent or role. */
function Eyebrow({ node, className }: { readonly node: PipelineNode; readonly className: string }) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const map = useMap();
    let text: ReactNode = '';
    let warn = false;
    /** Where a file agent lives: a small chip before the text. */
    let chip: string | null = null;
    if (node.kind === PipelineNodeKind.enum.agent) {
        if (node.repoAgent !== null) {
            chip = t('map.repoChip');
            text = t('map.repoAgentEyebrow', { repository: node.repoAgent.repoKey });
        } else if (node.machineAgent !== null) {
            chip = t('map.machineChip');
            text = t('map.machineAgentEyebrow', { name: node.machineAgent.name });
        } else {
            const agent = node.agentId === null ? undefined : map.agents.get(node.agentId);
            warn = agent === undefined;
            text = t('map.agentEyebrow', { agent: agent?.name ?? t('map.pickAgent') });
        }
    } else if (node.kind === PipelineNodeKind.enum.person) {
        text = node.who.trim()
            ? t('map.personEyebrow', { who: node.who.trim() })
            : t('kind.person');
    } else if (node.kind === PipelineNodeKind.enum.block) {
        const block = node.blockId === null ? undefined : map.blocks.get(node.blockId);
        warn = block === undefined;
        text =
            node.blockId === null
                ? t('map.flowPick')
                : block === undefined
                  ? t('map.missingBlock')
                  : block.kind === 'subpipeline'
                    ? t('map.flowEyebrow', { count: subPipelineBlockCount(block) })
                    : block.kind === 'mcp'
                      ? t('map.mcpEyebrow', { server: block.server.name })
                      : t(`kind.${block.kind}`);
    } else if (node.kind === PipelineNodeKind.enum.condition) {
        text = t('kind.condition');
    } else if (node.kind === PipelineNodeKind.enum.push) {
        text = t('map.pushEyebrow', { remote: node.remote });
    } else if (node.kind === PipelineNodeKind.enum.wait) {
        text = t(`map.waitEyebrow.${node.mode}`);
    }
    return (
        <span
            className={`flex min-w-0 items-center gap-1 truncate text-[0.625rem] font-semibold tracking-[0.06em] uppercase ${
                warn ? 'text-warn-text' : className
            }`}
        >
            {chip !== null && (
                <span className="flex-none rounded-[4px] border border-current px-1 py-px text-[0.5625rem] leading-3 tracking-normal normal-case">
                    {chip}
                </span>
            )}
            <span className="truncate">{text}</span>
        </span>
    );
}

/** Whole minutes, or minutes with one decimal. */
const minutesOf = (seconds: number): number => Math.round((seconds / 60) * 10) / 10;

/**
 * What a Push & PR block pushes and whether it opens a pull request; what a Wait block waits
 * for and how long.
 */
function BuiltInSummary({
    node,
}: {
    readonly node: Extract<PipelineNode, { kind: 'push' | 'wait' }>;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const map = useMap();
    let text: string;
    if (node.kind === PipelineNodeKind.enum.push) {
        const which = t(`map.pushRepos.${node.repositories}`, {
            count: node.repositoryKeys.length,
        });
        text = `${which} · ${
            node.openPr ? t(node.draft ? 'map.pushDraftPr' : 'map.pushPr') : t('map.pushNoPr')
        }`;
    } else if (node.mode === 'subTickets') {
        const from =
            node.subTicketsFrom === null
                ? undefined
                : map.graph.nodes.find(({ id }) => id === node.subTicketsFrom);
        text =
            from === undefined
                ? t('map.waitSubTickets')
                : t('map.waitSubTicketsOf', { block: nodeTitle(from) ?? from.id });
    } else if (node.mode === 'timer') {
        text = t('map.waitTimer', { minutes: minutesOf(node.timerSeconds) });
    } else {
        const timeout = t('map.waitTimeout', { minutes: minutesOf(node.timeoutSeconds) });
        text =
            node.mode === 'ci'
                ? `${t('map.waitPoll', { seconds: node.pollSeconds })} · ${timeout}`
                : `${node.matchPath} · ${timeout}`;
    }
    const subs =
        node.kind === PipelineNodeKind.enum.wait ? map.trail?.subTickets?.get(node.id) : undefined;
    return (
        <div className="px-3 pb-2">
            <span className="block truncate text-[0.6875rem] text-muted-foreground">{text}</span>
            {subs !== undefined && subs.length > 0 && (
                <ul
                    aria-label={t('map.subTicketsList')}
                    className="mt-1.5 flex flex-col gap-0.5 border-t border-line pt-1.5"
                >
                    {subs.map((sub) => (
                        <li
                            key={sub.key}
                            className="flex items-center gap-1.5 text-[0.6875rem]"
                            title={sub.title}
                        >
                            <span
                                aria-hidden="true"
                                className={`size-1.5 flex-none rounded-full ${SUB_TICKET_DOT[sub.status] ?? 'bg-line-3'}`}
                            />
                            <span className="font-mono">{sub.key}</span>
                            <span className="min-w-0 flex-1 truncate text-muted-foreground">
                                {sub.title}
                            </span>
                            <span className="text-muted-foreground">
                                {t(`map.subTicketStatus.${sub.status}`, {
                                    defaultValue: sub.status,
                                })}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

/** The dot of a sub-ticket's status under its Wait block on the ticket map. */
const SUB_TICKET_DOT: Readonly<Record<string, string>> = {
    running: 'bg-link animate-pulse',
    waiting: 'bg-warn',
    done: 'bg-ok',
    stuck: 'bg-err',
    stopped: 'bg-err',
};

/** "calls": the agent's own tools, the extra ones and "Ask a person", as chips. */
function Calls({ node }: { readonly node: Extract<PipelineNode, { kind: 'agent' }> }) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const map = useMap();
    const agent = node.agentId === null ? undefined : map.agents.get(node.agentId);
    const ids = [...new Set([...(agent?.tools ?? []), ...node.extraTools])];
    const tools = ids.flatMap((id) => {
        const block = map.blocks.get(id);
        return block ? [block] : [];
    });
    const attached = agent?.mcpServers ?? [];
    const servers = useWorkspaceMcpServers(attached.length > 0);
    return (
        <div className="flex flex-wrap items-center gap-1 px-3 pb-2">
            <span className="me-0.5 text-[0.625rem] text-faint">{t('map.calls')}</span>
            {tools.map((block) => (
                <Chip key={block.id} look={block.kind}>
                    {block.name}
                </Chip>
            ))}
            {attached.flatMap((one) => {
                const server = servers.find(({ id }) => id === one.serverId);
                if (server === undefined) return [];
                const count = allowedToolCount(one, server);
                return [
                    <Chip key={server.id} look="mcpServer" wide>
                        {one.mode === 'all' && count === null
                            ? t('map.mcpServerAll', { name: server.name })
                            : t('map.mcpServer', {
                                  name: server.name,
                                  count: count ?? one.tools.length,
                              })}
                        {server.worker !== undefined && ` · ${t('map.mcpServerWorker')}`}
                    </Chip>,
                ];
            })}
            <Chip look="person">{t('map.askPerson')}</Chip>
        </div>
    );
}

/** One skill as the map's tooltip names it: where it comes from, and whether it is there. */
function skillText(t: TFunction, skill: MapSkill): string {
    const { name, repositoryKey, branch, worker, missing } = skill;
    if (worker !== null) {
        return t(missing ? 'map.skillMachineMissing' : 'map.skillMachine', { name, worker });
    }
    if (repositoryKey === null) return t('map.skillLanded', { name });
    if (branch === null) {
        return t(missing ? 'map.skillRepoMainMissing' : 'map.skillRepoMain', {
            name,
            repository: repositoryKey,
        });
    }
    return t(missing ? 'map.skillMissing' : 'map.skillRepo', {
        name,
        repository: repositoryKey,
        branch,
    });
}

/**
 * "5 skills", with the list ("Skills: release-notes (Landed), review (hortus @ landed/THR-12),
 * jira-integration (machine · box)") as its tooltip. On the ticket map: the skills the block's
 * last run was given, as its worker reported them. Before a run (and in the editor): the skills
 * a machine or repository agent's file names, as the library's index has them.
 */
function RunSkills({ node }: { readonly node: Extract<PipelineNode, { kind: 'agent' }> }) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const map = useMap();
    const event = map.trail?.skills?.get(node.id);
    const skills = event?.skills ?? map.fileAgentSkills?.(node);
    if (skills === undefined || (event === undefined && skills.length === 0)) return null;
    const list = skills.map((skill) => skillText(t, skill)).join(', ');
    const text = t('map.skills', { list: list || t('map.skillsNone') });
    const missing = skills.some(({ missing: gone }) => gone);
    // One short line, so the card keeps the height the map was laid out with; the list is
    // its tooltip and its words for screen readers.
    return (
        <span
            title={text}
            className="inline-flex flex-none items-center gap-1 text-[0.6875rem] text-text-2"
        >
            <BookOpen
                aria-hidden="true"
                className={`size-3 ${missing ? 'text-err-text' : 'text-warn-text'}`}
                strokeWidth={2}
            />
            <span aria-hidden="true">{t('map.skillsCount', { count: skills.length })}</span>
            <span className="sr-only">{text}</span>
        </span>
    );
}

/** "3 tools · 1 rule · check", and "Open", which opens the agent block in place. */
function AgentSummary({ node }: { readonly node: Extract<PipelineNode, { kind: 'agent' }> }) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const map = useMap();
    const agent = node.agentId === null ? undefined : map.agents.get(node.agentId);
    const own = agentNodeRules(node, agent);
    const parts = [
        t('map.summaryTools', { count: own.toolCount }),
        t('map.summaryRules', { count: own.rules.length }),
        ...(own.checks.length > 0 ? [t('map.summaryCheck')] : []),
    ];
    return (
        <div className="flex items-center gap-2 px-3 pb-2">
            <span className="min-w-0 flex-1 truncate text-[0.6875rem] text-muted-foreground">
                {parts.join(' · ')}
            </span>
            {agent?.commandsMode === 'all' && (
                <span
                    title={t('map.allCommandsTitle')}
                    className="inline-flex h-5 flex-none items-center gap-1 rounded-full bg-warn-bg px-1.5 text-[0.6875rem] font-semibold whitespace-nowrap text-warn-text"
                >
                    <TerminalSquare aria-hidden="true" className="size-3" strokeWidth={2} />
                    {t('map.allCommands')}
                </span>
            )}
            <RunSkills node={node} />
            {map.onToggleOpen && map.trail === undefined && (
                <button
                    type="button"
                    className="nodrag inline-flex h-6 flex-none items-center gap-1 rounded-[6px] border border-line px-1.5 text-[0.6875rem] font-semibold text-text-2 hover:bg-active-bg focus-visible:outline-2 focus-visible:outline-primary"
                    aria-label={t('map.openAgent', { name: node.title })}
                    onClick={(event) => {
                        event.stopPropagation();
                        map.onToggleOpen?.(node.id);
                    }}
                >
                    <Maximize2 aria-hidden="true" className="size-3" strokeWidth={2} />
                    {t('map.open')}
                </button>
            )}
        </div>
    );
}

/** The titles of a flow's blocks, from its Input node along each first wire. */
function flowPathOf(graph: PipelineGraph): string[] {
    const titles: string[] = [];
    const seen = new Set<string>();
    let at = graph.nodes.find(({ kind }) => kind === PipelineNodeKind.enum.input)?.id;
    while (at !== undefined && !seen.has(at)) {
        seen.add(at);
        const node = graph.nodes.find(({ id }) => id === at);
        const title = node === undefined ? null : nodeTitle(node);
        if (title) titles.push(title);
        at = graph.edges.find(
            (edge) => edge.source === at && edge.sourceOutput !== 'failed',
        )?.target;
    }
    return titles;
}

/** "Open", which opens a flow block in place to show its map, after its blocks' titles. */
function FlowSummary({ node }: { readonly node: Extract<PipelineNode, { kind: 'block' }> }) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const map = useMap();
    const flow = node.blockId === null ? undefined : map.flowOf?.(node.blockId);
    if (flow === undefined || !map.onToggleOpen) return null;
    return (
        <div className="flex items-center gap-2 px-3 pb-2">
            <span className="min-w-0 flex-1 truncate text-[0.6875rem] text-muted-foreground">
                {flowPathOf(flow.graph).join(' → ')}
            </span>
            <button
                type="button"
                className="nodrag inline-flex h-6 flex-none items-center gap-1 rounded-[6px] border border-line px-1.5 text-[0.6875rem] font-semibold text-text-2 hover:bg-active-bg focus-visible:outline-2 focus-visible:outline-primary"
                aria-label={t('map.openFlow', { name: node.title })}
                onClick={(event) => {
                    event.stopPropagation();
                    map.onToggleOpen?.(node.id);
                }}
            >
                <Maximize2 aria-hidden="true" className="size-3" strokeWidth={2} />
                {t('map.open')}
            </button>
        </div>
    );
}

function Chip({
    look,
    children,
    wide = false,
}: {
    readonly look: NodeLook;
    readonly children: ReactNode;
    /** Room for a longer label: an MCP server's name, tools and "worker". */
    readonly wide?: boolean;
}) {
    const { icon: ChipIcon, tile } = NODE_LOOK[look];
    return (
        <span
            className={`inline-flex h-5 ${wide ? 'max-w-60' : 'max-w-40'} items-center gap-1 rounded-[6px] border border-muted-bg bg-surface ps-0.5 pe-1.5 text-[0.6875rem] font-medium whitespace-nowrap text-text-2`}
        >
            <span
                aria-hidden="true"
                className={`inline-flex size-4 flex-none items-center justify-center rounded-[5px] ${tile}`}
            >
                <ChipIcon className="size-2.5" strokeWidth={2} />
            </span>
            <span className="truncate">{children}</span>
        </span>
    );
}

/** A red mark on a block with problems; the banner above the map lists them. */
function ProblemBadge({ problems }: { readonly problems: readonly string[] }) {
    return (
        <span
            title={problems.join('\n')}
            className="absolute -top-2 -right-2 inline-flex h-5 min-w-5 items-center justify-center gap-0.5 rounded-full bg-err px-1 text-[0.6875rem] font-semibold text-on-err shadow-[0_0_0_2px_var(--bg)]"
        >
            <CircleAlert aria-hidden="true" className="size-3" strokeWidth={2.4} />
            {problems.length}
        </span>
    );
}
