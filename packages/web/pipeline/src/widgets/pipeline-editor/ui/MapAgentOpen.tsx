import {
    FAILED_OUTPUT_KEY,
    agentNodeRules,
    type AgentNode,
    type Block,
    type Milestone,
    type NodeOutput,
} from '@landed/contracts';
import { Badge, Button } from '@landed/design-system';
import { useCheckSummary } from '@landed/web-library';
import { ArrowRight, Flag, Minimize2, Plus, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NODE_LOOK } from '../../../shared/config/node-look';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import { useMap } from '../model/map-context';

/** An opened agent block's width on the map, in map units. */
export const OPEN_AGENT_WIDTH = 820;

/** Where the check card sits across an opened block: its left edge and its width, in map units. */
const CHECK_LEFT = 2 + 12 + 280 + 16;
const CHECK_WIDTH = OPEN_AGENT_WIDTH - CHECK_LEFT - 14;

/** Where output `index` of `count` sits on an opened block: under the check card's output. */
export const openPortLeft = (index: number, count: number): string =>
    `${CHECK_LEFT + ((index + 0.5) / count) * CHECK_WIDTH}px`;

const SMALL_CAPS = 'text-[0.625rem] font-semibold tracking-[0.06em] uppercase';

/**
 * An agent block opened in place: a dashed frame with "Agent · opened", "Save as block" (soon)
 * and Collapse; inside, the agent card (what it gets, calls and reports), each milestone with
 * the rule block it runs and its outputs going back to the agent ("→ agent"), "+ Add rule",
 * and the check before hand-off with the block's outputs. Editing is in the inspector.
 */
export function MapAgentOpen({
    node,
    outputs,
    selected,
    invalid,
}: {
    readonly node: AgentNode;
    readonly outputs: readonly NodeOutput[];
    readonly selected: boolean;
    readonly invalid: boolean;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const map = useMap();
    const agent = node.agentId === null ? undefined : map.agents.get(node.agentId);
    const own = agentNodeRules(node, agent);
    const look = NODE_LOOK.agent;
    const Icon = look.icon;
    const tools = [...new Set([...(agent?.tools ?? []), ...node.extraTools])].flatMap((id) => {
        const block = map.blocks.get(id);
        return block ? [block] : [];
    });
    const border = invalid
        ? 'border-err'
        : selected
          ? 'border-primary shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_12%,transparent)]'
          : 'border-line-3';
    const ruleless = own.milestones.filter(
        ({ key }) => !own.rules.some((rule) => rule.milestone === key),
    );

    return (
        <div
            className={`flex cursor-pointer flex-col gap-3 rounded-[16px] border-2 border-dashed bg-[color-mix(in_oklab,var(--bg)_82%,transparent)] p-3 pb-4 ${border}`}
        >
            <div className="flex items-center gap-2">
                <span className={`${SMALL_CAPS} ${look.eyebrow}`}>{t('open.eyebrow')}</span>
                <span className="truncate text-[0.875rem] font-semibold">{node.title}</span>
                <span className="flex-1" />
                <span className="inline-flex items-center gap-1.5">
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled
                        className="nodrag h-7 text-[0.75rem]"
                    >
                        {t('open.saveAsBlock')}
                    </Button>
                    <Badge variant="neutral">{t('open.soon')}</Badge>
                </span>
                {map.onToggleOpen && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="nodrag h-7 text-[0.75rem]"
                        onClick={(event) => {
                            event.stopPropagation();
                            map.onToggleOpen?.(node.id);
                        }}
                    >
                        <Minimize2 aria-hidden="true" className="size-3.5!" />
                        {t('open.collapse')}
                    </Button>
                )}
            </div>

            <div className="grid grid-cols-[17.5rem_minmax(0,1fr)] items-start gap-4">
                <div className="flex flex-col overflow-hidden rounded-[12px] border border-line bg-background shadow-[0_1px_2px_#0f10110f,0_6px_16px_-4px_#0f101114]">
                    <div className="flex items-center gap-2.5 px-3 pt-2.5 pb-1.5">
                        <span
                            aria-hidden="true"
                            className={`inline-flex size-7.5 flex-none items-center justify-center rounded-[8px] ${look.tile}`}
                        >
                            <Icon className="size-4" strokeWidth={1.8} />
                        </span>
                        <span className="flex min-w-0 flex-col leading-4">
                            <span className={`truncate ${SMALL_CAPS} ${look.eyebrow}`}>
                                {t('map.agentEyebrow', {
                                    agent: agent?.name ?? t('map.pickAgent'),
                                })}
                            </span>
                            <span className="truncate text-[0.875rem] leading-5 font-semibold">
                                {node.title}
                            </span>
                        </span>
                    </div>
                    <ChipRow label={t('open.gets')}>
                        {node.inputs.length === 0 && <Muted>{t('open.nothing')}</Muted>}
                        {node.inputs.map((ref) => (
                            <span
                                key={ref}
                                className="inline-flex h-5 items-center rounded-[6px] bg-muted-bg px-1.5 font-mono text-[0.625rem] text-code-text"
                            >
                                {ref}
                            </span>
                        ))}
                    </ChipRow>
                    <ChipRow label={t('map.calls')}>
                        {tools.map((block) => (
                            <BlockChip key={block.id} block={block} />
                        ))}
                        <span className="inline-flex h-5 items-center rounded-[6px] border border-muted-bg bg-surface px-1.5 text-[0.6875rem] font-medium text-text-2">
                            {t('map.askPerson')}
                        </span>
                    </ChipRow>
                    <ChipRow label={t('open.reports')}>
                        {own.milestones.length === 0 && <Muted>{t('open.noMilestones')}</Muted>}
                        {own.milestones.map((milestone) => (
                            <MilestoneChip key={milestone.key} milestone={milestone} />
                        ))}
                    </ChipRow>
                    {node.instructions.trim() && (
                        <p className="line-clamp-3 border-t border-line px-3 py-2 text-[0.6875rem] text-text-2">
                            {node.instructions}
                        </p>
                    )}
                </div>

                <div className="flex min-w-0 flex-col gap-2">
                    <span className={`${SMALL_CAPS} text-faint`}>{t('open.rules')}</span>
                    {own.rules.map((rule) => {
                        const milestone = own.milestones.find(({ key }) => key === rule.milestone);
                        const block = map.blocks.get(rule.blockId);
                        return (
                            <div key={rule.id} className="flex items-center gap-2">
                                <MilestoneChip
                                    milestone={milestone ?? rule.milestone}
                                    className="w-44"
                                />
                                <ArrowRight
                                    aria-hidden="true"
                                    className="size-3.5 flex-none text-faint"
                                />
                                <RuleBlock block={block} retries={rule.retries} />
                            </div>
                        );
                    })}
                    {ruleless.map((milestone) => (
                        <div key={milestone.key} className="flex items-center gap-2">
                            <MilestoneChip milestone={milestone} className="w-44" />
                            <ArrowRight
                                aria-hidden="true"
                                className="size-3.5 flex-none text-faint"
                            />
                            <Muted>{t('open.noted')}</Muted>
                        </div>
                    ))}
                    {own.rules.length === 0 && ruleless.length === 0 && (
                        <Muted>{t('open.noRules')}</Muted>
                    )}
                    {!map.readOnly && map.onAddRule && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="nodrag h-7 self-start px-1.5 text-[0.75rem] text-link"
                            disabled={own.milestones.length === 0}
                            onClick={(event) => {
                                event.stopPropagation();
                                map.onAddRule?.(node.id);
                            }}
                        >
                            <Plus aria-hidden="true" className="size-3.5!" />
                            {t('open.addRule')}
                        </Button>
                    )}

                    <span className={`${SMALL_CAPS} mt-1 text-faint`}>{t('open.check')}</span>
                    <CheckCard
                        node={node}
                        checks={own}
                        outputs={outputs}
                        tries={agent?.checkTries ?? 2}
                    />
                </div>
            </div>
        </div>
    );
}

function ChipRow({ label, children }: { readonly label: string; readonly children: ReactNode }) {
    return (
        <div className="flex flex-wrap items-center gap-1 px-3 pb-2">
            <span className="me-0.5 w-14 text-[0.625rem] text-faint">{label}</span>
            {children}
        </div>
    );
}

function Muted({ children }: { readonly children: ReactNode }) {
    return <span className="text-[0.6875rem] text-faint">{children}</span>;
}

function MilestoneChip({
    milestone,
    className = '',
}: {
    readonly milestone: Milestone | string;
    readonly className?: string;
}) {
    const label = typeof milestone === 'string' ? milestone : milestone.label || milestone.key;
    return (
        <span
            className={`inline-flex h-6 max-w-full flex-none items-center gap-1 rounded-[6px] bg-mod-bg px-1.5 text-[0.6875rem] font-semibold text-mod-text ${className}`}
        >
            <Flag aria-hidden="true" className="size-3 flex-none" strokeWidth={2.2} />
            <span className="truncate">{label}</span>
        </span>
    );
}

function BlockChip({ block }: { readonly block: Block }) {
    const { icon: ChipIcon, tile } = NODE_LOOK[block.kind];
    return (
        <span className="inline-flex h-5 max-w-36 items-center gap-1 rounded-[6px] border border-muted-bg bg-surface ps-0.5 pe-1.5 text-[0.6875rem] font-medium whitespace-nowrap text-text-2">
            <span
                aria-hidden="true"
                className={`inline-flex size-4 flex-none items-center justify-center rounded-[5px] ${tile}`}
            >
                <ChipIcon className="size-2.5" strokeWidth={2} />
            </span>
            <span className="truncate">{block.name}</span>
        </span>
    );
}

/** A rule's block: its name, then each output with "→ agent"; Failed in red, with its retries. */
function RuleBlock({
    block,
    retries,
}: {
    readonly block: Block | undefined;
    readonly retries: number;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    if (block === undefined) {
        return <span className="text-[0.6875rem] text-warn-text">{t('map.missingBlock')}</span>;
    }
    const look = NODE_LOOK[block.kind];
    const Icon = look.icon;
    const outputs = [
        ...block.outputs.map(({ key, label }) => ({ key, label, failed: false })),
        { key: FAILED_OUTPUT_KEY, label: t('map.failed'), failed: true },
    ];
    return (
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[10px] border border-line bg-background">
            <div className="flex items-center gap-2 px-2.5 py-1.5">
                <span
                    aria-hidden="true"
                    className={`inline-flex size-5.5 flex-none items-center justify-center rounded-[6px] ${look.tile}`}
                >
                    <Icon className="size-3" strokeWidth={2} />
                </span>
                <span className="truncate text-[0.75rem] font-semibold">{block.name}</span>
            </div>
            <div className="flex flex-wrap gap-1.5 border-t border-line bg-surface px-2.5 py-1.5">
                {outputs.map((output) => (
                    <span
                        key={output.key}
                        className={`inline-flex h-5 items-center gap-1 rounded-full border border-dashed px-1.5 text-[0.625rem] font-semibold whitespace-nowrap ${
                            output.failed
                                ? 'border-err-line text-err-text'
                                : 'border-line-3 text-ok-text'
                        }`}
                    >
                        {output.label}
                        <span className="font-normal text-faint">
                            {output.failed && retries > 0
                                ? t('open.retryThen', { count: retries })
                                : t('open.toAgent')}
                        </span>
                    </span>
                ))}
            </div>
        </div>
    );
}

/** The check before hand-off: one line per check, the tries, then the block's outputs. */
function CheckCard({
    node,
    checks,
    outputs,
    tries,
}: {
    readonly node: AgentNode;
    readonly checks: ReturnType<typeof agentNodeRules>;
    readonly outputs: readonly NodeOutput[];
    readonly tries: number;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const map = useMap();
    const summary = useCheckSummary();
    const names = {
        output: (key: string) => outputs.find((one) => one.key === key)?.label ?? key,
        milestone: (key: string) => checks.milestones.find((one) => one.key === key)?.label ?? key,
        block: (id: string) => map.blocks.get(id)?.name ?? t('map.missingBlock'),
    };
    const applying = checks.checks.filter(
        (check) => !('output' in check) || outputs.some(({ key }) => key === check.output),
    );
    return (
        <div
            data-node={node.id}
            className="flex flex-col overflow-hidden rounded-[12px] border border-line bg-background"
        >
            <div className="flex items-start gap-2 px-3 py-2">
                <ShieldCheck
                    aria-hidden="true"
                    className="mt-0.5 size-4 flex-none text-ok-text"
                    strokeWidth={1.9}
                />
                <ul className="flex min-w-0 flex-1 flex-col gap-0.5 text-[0.75rem]">
                    {applying.map((check) => (
                        <li key={check.id} className="truncate">
                            {summary(check, names)}
                        </li>
                    ))}
                    {applying.length === 0 && <li className="text-faint">{t('open.noChecks')}</li>}
                    {applying.length > 0 && (
                        <li className="text-[0.6875rem] text-faint">
                            {t('open.tries', { count: tries })}
                        </li>
                    )}
                </ul>
            </div>
            <div className="flex h-7 border-t border-line bg-surface">
                {outputs.map((output) => (
                    <span
                        key={output.key}
                        className="flex min-w-0 flex-1 items-center justify-center gap-1 px-1 text-[0.6875rem] font-semibold whitespace-nowrap text-info-text"
                    >
                        <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                        <span className="truncate">{output.label}</span>
                    </span>
                ))}
            </div>
        </div>
    );
}
