import {
    AgentCheckKind,
    milestoneRefsIn,
    ruleIssues,
    type AgentCheck,
    type AgentRule,
    type AgentTemplate,
    type Milestone,
} from '../library/agent.schema';
import { FAILED_OUTPUT_KEY, type BlockKind } from '../library/block.schema';
import { parseConditionExpression, type ConditionAst } from '../run/condition-expression';
import { isJsonCondition, parseJsonPath } from '../run/json-path';
import type { BlockInput, SubPipelineOutput } from '../library/block.schema';
import {
    DEFAULT_PIPELINE_LOOPS,
    MAX_FLOW_DEPTH,
    PipelineNodeKind,
    type AgentNode,
    type LibraryBlockNode,
    type NodeRepos,
    type PipelineEdge,
    type PipelineGraph,
    type PipelineNode,
    type PipelineProblem,
    type PushNode,
    type WaitNode,
    DEFAULT_GITHUB_TOKEN_SECRET,
    DEFAULT_PR_BODY,
    DEFAULT_PR_TITLE,
    DEFAULT_PUSH_REMOTE,
    DEFAULT_WAIT_POLL_SECONDS,
    DEFAULT_WAIT_TIMEOUT_SECONDS,
    DEFAULT_WAIT_TIMER_SECONDS,
    PROJECT_REPOS,
    TICKET_FOLDER,
} from './pipeline.schema';

// The rules of a pipeline map, as pure functions: the web app checks a map with them before it
// saves, and the API checks it again before it stores it. Nothing here reads a database: what
// the workspace's library holds is passed in as a `PipelineCatalog`.

/** The title the Start block is referred to by: `@Ticket.title`. */
export const START_REF_TITLE = 'Ticket';
/** The Start block's one output. */
export const START_OUTPUT_KEY = 'ticket';
/** The title a sub-pipeline's Input node is referred to by: `@Input.<name>`. */
export const INPUT_REF_TITLE = 'Input';
/** A sub-pipeline's Input node's one output. */
export const INPUT_OUTPUT_KEY = 'input';
/**
 * The fields the Start block hands on: `@Ticket.title`, `@Ticket.type`…; `key` is the ticket's
 * id (`WEB-12`), `repos` lists the keys of the ticket's repositories, `changedRepos` those with
 * changes on the ticket's branch so far.
 */
export const START_FIELDS = [
    'key',
    'title',
    'description',
    'type',
    'labels',
    'repos',
    'changedRepos',
] as const;
/**
 * The field every agent and script block hands on besides its output's: the keys of the
 * repositories its job changed (`@Write code.changedRepos contains "web"`).
 */
export const CHANGED_REPOS_FIELD = 'changedRepos';
/** A condition's outputs. */
export const CONDITION_YES_KEY = 'yes';
export const CONDITION_NO_KEY = 'no';
/** A condition with branches: the output when no branch's expression is true. */
export const CONDITION_OTHER_KEY = 'other';
/** A flow block whose flow is not picked yet: its one output, where the flow's outputs go. */
export const FLOW_NEXT_KEY = 'next';
/** A Push & PR block's outputs: it pushed, there was nothing to push, or it failed. */
export const PUSH_OUTPUT_PUSHED = 'pushed';
export const PUSH_OUTPUT_NOTHING = 'nothing';
/** The fields a Push & PR block hands on when it pushed, and when it failed. */
export const PUSH_PUSHED_FIELDS = ['prs', 'branches'] as const;
export const PUSH_FAILED_FIELDS = ['error', 'repo'] as const;
/** A Wait block's outputs: CI passed or failed, the wait timed out, or the timer is done. */
export const WAIT_OUTPUT_PASSED = 'passed';
export const WAIT_OUTPUT_TIMED_OUT = 'timed_out';
export const WAIT_OUTPUT_DONE = 'done';
/** The fields a CI wait hands on when it is over, and those it has when it failed. */
export const WAIT_CI_FIELDS = ['runs'] as const;
export const WAIT_CI_FAILED_FIELDS = ['runs', 'failedJobs', 'log'] as const;
/**
 * A Wait on sub-tickets' outputs: every sub-ticket is done and its branch was merged (`done`,
 * "All done"), or one was stopped or got stuck (`failed`, "Some failed"); both hand on the
 * sub-tickets with their status.
 */
export const WAIT_SUB_TICKETS_FIELD = 'subTickets';
/** The field every webhook output hands on: the whole payload. */
export const WAIT_PAYLOAD_FIELD = 'payload';
/** A person block's outputs when it is added. */
export const PERSON_ANSWERED_KEY = 'answered';
export const PERSON_CANCEL_KEY = 'cancel';
/**
 * The fields every person block's output hands on besides its own: the comment the person
 * wrote for the next step (empty when none) and who answered (`@Review.note`).
 */
export const PERSON_NOTE_FIELD = 'note';
export const PERSON_ANSWERED_BY_FIELD = 'answeredBy';
export const PERSON_BUILT_IN_FIELDS = [PERSON_NOTE_FIELD, PERSON_ANSWERED_BY_FIELD] as const;

/** What the rules need to know of a library block. A contract `Block` is one. */
export interface CatalogBlock {
    readonly name: string;
    readonly kind: BlockKind;
    readonly usableAsTool: boolean;
    readonly inputs: readonly { readonly name: string }[];
    readonly outputs: readonly {
        readonly key: string;
        readonly label: string;
        readonly fields: readonly { readonly name: string; readonly source?: string }[];
    }[];
    /** Sub-pipelines: their map. */
    readonly graph?: PipelineGraph;
}

/** What the rules need to know of an agent: what it brings to every block that runs it. */
export interface CatalogAgent {
    readonly tools: readonly string[];
    readonly milestones: readonly Milestone[];
    readonly rules: readonly AgentRule[];
    readonly checks: readonly AgentCheck[];
}

/**
 * What the workspace's library holds, for the rules: its agents' ids, what each agent brings
 * (when known) and its blocks by id.
 */
export interface PipelineCatalog {
    readonly agentIds: ReadonlySet<string>;
    readonly agents?: ReadonlyMap<string, CatalogAgent>;
    readonly blocks: ReadonlyMap<string, CatalogBlock>;
    /** A sub-pipeline's map: the names of its inputs, which its Input node hands on. */
    readonly inputNames?: readonly string[];
    /**
     * A project's pipeline: the keys of the project's repositories, which its agent and script
     * blocks may name. Unchecked when absent (flows, which run in any project).
     */
    readonly repositoryKeys?: ReadonlySet<string>;
    /**
     * Machine agents (`~/.claude/agents/<name>.md`) by name, with the names of the workers whose
     * last machine scan listed each. Unchecked when absent.
     */
    readonly machineAgents?: ReadonlyMap<string, readonly string[]>;
}

/** What an agent block runs with: its agent's milestones, rules and checks, then its own. */
export interface AgentNodeRules {
    readonly milestones: readonly Milestone[];
    readonly rules: readonly AgentRule[];
    readonly checks: readonly AgentCheck[];
    /** How many block tools it may call: its agent's and the block's extra ones, each once. */
    readonly toolCount: number;
}

/** An agent block's milestones, rules and checks: its agent's first, then the block's own. */
export function agentNodeRules(node: AgentNode, agent: CatalogAgent | undefined): AgentNodeRules {
    return {
        milestones: [...(agent?.milestones ?? []), ...node.milestones],
        rules: [...(agent?.rules ?? []), ...node.rules],
        checks: [...(agent?.checks ?? []), ...node.checks],
        toolCount: new Set([...(agent?.tools ?? []), ...node.extraTools]).size,
    };
}

/** A milestone's tool name for `claude`: `mcp__landed__milestone_<key>`. */
export const milestoneToolName = (key: string): string => `mcp__landed__milestone_${key}`;

/**
 * How an output is drawn: `output` for an agent's, a person's or a condition's, `passed` for a
 * library block's own, `failed` for the built-in Failed output.
 */
export type PipelineOutputTone = 'output' | 'passed' | 'failed';

/** One output of a block on the map, whatever its kind. */
export interface NodeOutput {
    readonly key: string;
    readonly label: string;
    readonly fields: readonly string[];
    readonly tone: PipelineOutputTone;
}

/** The outputs a block has on the map, in the order its ports are drawn. */
export function nodeOutputs(node: PipelineNode, catalog: PipelineCatalog): NodeOutput[] {
    switch (node.kind) {
        case PipelineNodeKind.enum.start:
            return [
                {
                    key: START_OUTPUT_KEY,
                    label: START_REF_TITLE,
                    fields: [...START_FIELDS],
                    tone: 'output',
                },
            ];
        case PipelineNodeKind.enum.done:
        case PipelineNodeKind.enum.output:
            return [];
        case PipelineNodeKind.enum.input:
            return [
                {
                    key: INPUT_OUTPUT_KEY,
                    label: INPUT_REF_TITLE,
                    fields: [...(catalog.inputNames ?? [])],
                    tone: 'output',
                },
            ];
        case PipelineNodeKind.enum.agent:
        case PipelineNodeKind.enum.person:
            return node.outputs.map((output) => ({
                key: output.key,
                label: output.label,
                fields: output.fields.map(({ name }) => name),
                tone: 'output',
            }));
        case PipelineNodeKind.enum.condition:
            if (node.branches.length > 0) {
                return [
                    ...node.branches.map(
                        ({ key, label }): NodeOutput => ({
                            key,
                            label,
                            fields: [],
                            tone: 'output',
                        }),
                    ),
                    { key: CONDITION_OTHER_KEY, label: 'Other', fields: [], tone: 'output' },
                ];
            }
            return [
                { key: CONDITION_NO_KEY, label: 'No', fields: [], tone: 'output' },
                { key: CONDITION_YES_KEY, label: 'Yes', fields: [], tone: 'output' },
            ];
        case PipelineNodeKind.enum.push:
            return [
                {
                    key: PUSH_OUTPUT_PUSHED,
                    label: 'Pushed',
                    fields: [...PUSH_PUSHED_FIELDS],
                    tone: 'passed',
                },
                { key: PUSH_OUTPUT_NOTHING, label: 'Nothing to push', fields: [], tone: 'output' },
                {
                    key: FAILED_OUTPUT_KEY,
                    label: 'Failed',
                    fields: [...PUSH_FAILED_FIELDS],
                    tone: 'failed',
                },
            ];
        case PipelineNodeKind.enum.wait:
            return waitOutputs(node);
        case PipelineNodeKind.enum.block: {
            if (node.blockId === null) {
                return [{ key: FLOW_NEXT_KEY, label: 'Next', fields: [], tone: 'output' }];
            }
            const block = catalog.blocks.get(node.blockId);
            const own: NodeOutput[] = (block?.outputs ?? []).map((output) => ({
                key: output.key,
                label: output.label,
                fields: output.fields.map(({ name }) => name),
                tone: 'passed',
            }));
            return [
                { key: FAILED_OUTPUT_KEY, label: 'Failed', fields: ['error'], tone: 'failed' },
                ...own,
            ];
        }
    }
}

/**
 * A Wait block's outputs: CI's Passed, Failed and Timed out; a webhook's own outputs, then
 * Failed (no condition held) and Timed out; a timer's Done.
 */
export function waitOutputs(node: WaitNode): NodeOutput[] {
    const timedOut: NodeOutput = {
        key: WAIT_OUTPUT_TIMED_OUT,
        label: 'Timed out',
        fields: node.mode === 'ci' ? [...WAIT_CI_FIELDS] : [],
        tone: 'failed',
    };
    switch (node.mode) {
        case 'ci':
            return [
                {
                    key: WAIT_OUTPUT_PASSED,
                    label: 'Passed',
                    fields: [...WAIT_CI_FIELDS],
                    tone: 'passed',
                },
                {
                    key: FAILED_OUTPUT_KEY,
                    label: 'Failed',
                    fields: [...WAIT_CI_FAILED_FIELDS],
                    tone: 'failed',
                },
                timedOut,
            ];
        case 'webhook': {
            const fields = [WAIT_PAYLOAD_FIELD, ...node.fields.map(({ name }) => name)];
            return [
                ...node.branches.map(
                    ({ key, label }): NodeOutput => ({ key, label, fields, tone: 'passed' }),
                ),
                { key: FAILED_OUTPUT_KEY, label: 'Failed', fields, tone: 'failed' },
                timedOut,
            ];
        }
        case 'timer':
            return [{ key: WAIT_OUTPUT_DONE, label: 'Done', fields: [], tone: 'passed' }];
        case 'subTickets':
            return [
                {
                    key: WAIT_OUTPUT_DONE,
                    label: 'All done',
                    fields: [WAIT_SUB_TICKETS_FIELD],
                    tone: 'passed',
                },
                {
                    key: FAILED_OUTPUT_KEY,
                    label: 'Some failed',
                    fields: [WAIT_SUB_TICKETS_FIELD],
                    tone: 'failed',
                },
            ];
    }
}

/** Whether a run that finished with `output` counts as failed on the timeline. */
export function isFailedOutput(node: PipelineNode, output: string): boolean {
    if (node.kind === PipelineNodeKind.enum.wait) {
        return output === FAILED_OUTPUT_KEY || output === WAIT_OUTPUT_TIMED_OUT;
    }
    return (
        output === FAILED_OUTPUT_KEY &&
        (node.kind === PipelineNodeKind.enum.block || node.kind === PipelineNodeKind.enum.push)
    );
}

/** Whether a block runs a job that may change the ticket's repositories: an agent or a script. */
export function changesRepositories(node: PipelineNode, catalog: PipelineCatalog): boolean {
    if (node.kind === PipelineNodeKind.enum.agent || node.kind === PipelineNodeKind.enum.push) {
        return true;
    }
    return (
        node.kind === PipelineNodeKind.enum.block &&
        node.blockId !== null &&
        catalog.blocks.get(node.blockId)?.kind === 'script'
    );
}

/**
 * The fields other blocks may refer to on a block: those of its outputs, `changedRepos` on an
 * agent or a script block, and `note` and `answeredBy` on a person block.
 */
export function nodeRefFields(node: PipelineNode, catalog: PipelineCatalog): string[] {
    const fields = nodeOutputs(node, catalog).flatMap((output) => [...output.fields]);
    if (changesRepositories(node, catalog)) fields.push(CHANGED_REPOS_FIELD);
    if (node.kind === PipelineNodeKind.enum.person) fields.push(...PERSON_BUILT_IN_FIELDS);
    return [...new Set(fields)];
}

/** One block of a map that names a repository: an agent's chosen ones, a script's own. */
export interface NodeRepositoryUse {
    readonly repositoryKey: string;
    readonly nodeId: string;
    readonly nodeTitle: string;
}

/**
 * The repository keys an expression names: the strings it asks a list of repositories about
 * (`@Ticket.changedRepos contains "web"`, `@Ticket.repos contains "api"`). None when it does
 * not parse.
 */
export function repositoryKeysInExpression(expression: string): string[] {
    let ast: ConditionAst;
    try {
        ast = parseConditionExpression(expression);
    } catch {
        return [];
    }
    const keys: string[] = [];
    const isRepoList = (node: ConditionAst): boolean =>
        node.type === 'ref' && (node.field === CHANGED_REPOS_FIELD || node.field === 'repos');
    const walk = (node: ConditionAst): void => {
        if (node.type === 'not') walk(node.operand);
        if (node.type === 'and' || node.type === 'or') {
            walk(node.left);
            walk(node.right);
        }
        if (node.type !== 'compare') return;
        if (
            node.operator === 'contains' &&
            isRepoList(node.left) &&
            node.right.type === 'literal' &&
            typeof node.right.value === 'string'
        ) {
            keys.push(node.right.value);
        }
        walk(node.left);
        walk(node.right);
    };
    walk(ast);
    return keys;
}

/**
 * The repositories the blocks of a map name, by block, each key once per block: an agent's
 * repositories, a script's "Run in repository", and the keys a condition asks about.
 */
export function repositoryUsesOf(graph: PipelineGraph): NodeRepositoryUse[] {
    return graph.nodes.flatMap((node): NodeRepositoryUse[] => {
        const of = (keys: readonly string[], title: string) =>
            [...new Set(keys)].map((repositoryKey) => ({
                repositoryKey,
                nodeId: node.id,
                nodeTitle: title,
            }));
        if (node.kind === PipelineNodeKind.enum.agent) {
            const repos = nodeReposOf(node);
            return of(repos.source === 'specific' ? repos.keys : [], node.title);
        }
        if (node.kind === PipelineNodeKind.enum.block) {
            const repos = nodeReposOf(node);
            const runIn =
                node.repository !== null && node.repository !== TICKET_FOLDER
                    ? [node.repository]
                    : [];
            return of([...(repos.source === 'specific' ? repos.keys : []), ...runIn], node.title);
        }
        if (node.kind === PipelineNodeKind.enum.condition) {
            const expressions = [node.expression, ...node.branches.map((b) => b.expression)];
            return of(expressions.flatMap(repositoryKeysInExpression), node.title);
        }
        if (node.kind === PipelineNodeKind.enum.push && node.repositories === 'picked') {
            return of(node.repositoryKeys, node.title);
        }
        return [];
    });
}

/**
 * Which repositories an agent or a script block works in. A block saved before the choice
 * reads its older fields: an agent's `repositories` (null: the project's defaults), a script's
 * "Run in repository" (a key: that repository; otherwise the project's primary one).
 */
export function nodeReposOf(node: AgentNode | LibraryBlockNode): NodeRepos {
    if (node.repos !== null) return node.repos;
    if (node.kind === PipelineNodeKind.enum.agent) {
        return node.repositories === null
            ? PROJECT_REPOS
            : { source: 'specific', keys: [...node.repositories], ref: '' };
    }
    return node.repository !== null && node.repository !== TICKET_FOLDER
        ? { source: 'specific', keys: [node.repository], ref: '' }
        : PROJECT_REPOS;
}

/** The title other blocks refer to a block by; null for Done, which hands nothing on. */
export function nodeTitle(node: PipelineNode): string | null {
    if (node.kind === PipelineNodeKind.enum.start) return START_REF_TITLE;
    if (node.kind === PipelineNodeKind.enum.input) return INPUT_REF_TITLE;
    if (node.kind === PipelineNodeKind.enum.done || node.kind === PipelineNodeKind.enum.output) {
        return null;
    }
    return node.title;
}

/** One `@<title>.<field>` reference in a text. */
export interface PipelineRefMatch {
    /** As written, e.g. `@Write spec.spec`. */
    readonly ref: string;
    readonly title: string;
    readonly field: string;
}

const REF_PATTERN = /@([^@.\s][^@.\r\n]*?)\.([a-z][A-Za-z0-9_]*)/g;

/** The references in a text, each once, in order. */
export function refsIn(text: string): PipelineRefMatch[] {
    const seen = new Set<string>();
    const refs: PipelineRefMatch[] = [];
    for (const match of text.matchAll(REF_PATTERN)) {
        const title = (match[1] ?? '').trim();
        const field = match[2] ?? '';
        const ref = `@${title}.${field}`;
        if (title === '' || seen.has(ref)) continue;
        seen.add(ref);
        refs.push({ ref, title, field });
    }
    return refs;
}

/** The reference to a block's output field, as the map writes it. */
export const refTo = (title: string, field: string): string => `@${title}.${field}`;

/** The reference a block's repositories come from, when they come from data. */
function repoRefOf(node: AgentNode | LibraryBlockNode): string[] {
    const repos = node.repos;
    return repos !== null && repos.source === 'data' && repos.ref !== '' ? [repos.ref] : [];
}

/** The texts of a block that may hold references. */
export function nodeTexts(node: PipelineNode): string[] {
    switch (node.kind) {
        case PipelineNodeKind.enum.agent:
            return [node.instructions, ...node.inputs, ...repoRefOf(node)];
        case PipelineNodeKind.enum.person:
            return [node.question];
        case PipelineNodeKind.enum.block:
            return [...node.inputs.map(({ value }) => value), ...repoRefOf(node)];
        case PipelineNodeKind.enum.condition:
            return node.branches.length > 0
                ? node.branches.map(({ expression }) => expression)
                : [node.expression];
        case PipelineNodeKind.enum.push:
            return [node.prTitle, node.prBody];
        default:
            return [];
    }
}

/** The wires whose two ends are on the map, by source block, in the map's order. */
function outgoing(graph: PipelineGraph): Map<string, PipelineEdge[]> {
    const ids = new Set(graph.nodes.map(({ id }) => id));
    const bySource = new Map<string, PipelineEdge[]>();
    for (const edge of graph.edges) {
        if (!ids.has(edge.source) || !ids.has(edge.target)) continue;
        const list = bySource.get(edge.source) ?? [];
        list.push(edge);
        bySource.set(edge.source, list);
    }
    return bySource;
}

/** The blocks a wire path from `from` reaches, `from` itself included. */
export function reachableFrom(graph: PipelineGraph, from: string): Set<string> {
    const bySource = outgoing(graph);
    const seen = new Set<string>([from]);
    const queue = [from];
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
        for (const edge of bySource.get(id) ?? []) {
            if (seen.has(edge.target)) continue;
            seen.add(edge.target);
            queue.push(edge.target);
        }
    }
    return seen;
}

/**
 * The blocks that come before `nodeId`: those with a wire path of at least one wire to it. A
 * block on a loop comes before itself.
 */
export function upstreamOf(graph: PipelineGraph, nodeId: string): Set<string> {
    const byTarget = new Map<string, string[]>();
    for (const edges of outgoing(graph).values()) {
        for (const edge of edges) {
            byTarget.set(edge.target, [...(byTarget.get(edge.target) ?? []), edge.source]);
        }
    }
    const seen = new Set<string>();
    const queue = [nodeId];
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
        for (const source of byTarget.get(id) ?? []) {
            if (seen.has(source)) continue;
            seen.add(source);
            queue.push(source);
        }
    }
    return seen;
}

/**
 * The ids of the wires that go back: walking the map depth first from Start (then from any
 * block Start does not reach), in the order of the wires, a wire to a block still on the walked
 * path goes back to an ancestor.
 */
export function loopEdgeIds(graph: PipelineGraph): Set<string> {
    const bySource = outgoing(graph);
    const state = new Map<string, 'open' | 'done'>();
    const loops = new Set<string>();
    const walk = (root: string) => {
        if (state.has(root)) return;
        const stack: { id: string; next: number }[] = [{ id: root, next: 0 }];
        state.set(root, 'open');
        while (stack.length > 0) {
            const top = stack[stack.length - 1];
            if (top === undefined) break;
            const edges = bySource.get(top.id) ?? [];
            const edge = edges[top.next];
            if (edge === undefined) {
                state.set(top.id, 'done');
                stack.pop();
                continue;
            }
            top.next += 1;
            const seen = state.get(edge.target);
            if (seen === 'open') loops.add(edge.id);
            else if (seen === undefined) {
                state.set(edge.target, 'open');
                stack.push({ id: edge.target, next: 0 });
            }
        }
    };
    const roots = graph.nodes.filter(
        ({ kind }) => kind === PipelineNodeKind.enum.start || kind === PipelineNodeKind.enum.input,
    );
    roots.forEach(({ id }) => walk(id));
    graph.nodes.forEach(({ id }) => walk(id));
    return loops;
}

/** Everything wrong with a project's pipeline, in a stable order; empty when it may be saved. */
export function pipelineProblems(
    graph: PipelineGraph,
    catalog: PipelineCatalog,
): PipelineProblem[] {
    return mapProblems(graph, catalog, null);
}

/** What a sub-pipeline's map is checked with besides the library. */
interface SubPipelineScope {
    /** The sub-pipeline's own id, when it is saved: it may not hold itself. */
    readonly selfId: string | null;
    /** Whether agents call it as a tool: then only library blocks and conditions. */
    readonly toolSafe: boolean;
    /** Whether another flow holds it: then it may hold no flow. */
    readonly heldByFlow: boolean;
}

/** The flows a map holds, by their block ids, each once. */
export function flowIdsIn(graph: PipelineGraph, catalog: PipelineCatalog): string[] {
    const ids = graph.nodes.flatMap((node) =>
        node.kind === PipelineNodeKind.enum.block &&
        node.blockId !== null &&
        catalog.blocks.get(node.blockId)?.kind === 'subpipeline'
            ? [node.blockId]
            : [],
    );
    return [...new Set(ids)];
}

/**
 * How many levels of flows a flow is: 1 when it holds no flow, 2 when it holds flows that
 * hold none, and so on. A flow that holds itself counts as too deep.
 */
export function flowLevels(
    catalog: PipelineCatalog,
    flowId: string,
    seen: ReadonlySet<string> = new Set(),
): number {
    if (seen.has(flowId)) return MAX_FLOW_DEPTH + 1;
    const graph = catalog.blocks.get(flowId)?.graph;
    if (graph === undefined) return 1;
    const next = new Set([...seen, flowId]);
    const inner = flowIdsIn(graph, catalog).map((id) => flowLevels(catalog, id, next));
    return 1 + Math.max(0, ...inner);
}

/** Whether the flow `flowId` holds the flow `targetId`, directly or through other flows. */
export function flowHolds(
    catalog: PipelineCatalog,
    flowId: string,
    targetId: string,
    seen: Set<string> = new Set(),
): boolean {
    if (seen.has(flowId)) return false;
    seen.add(flowId);
    const graph = catalog.blocks.get(flowId)?.graph;
    if (graph === undefined) return false;
    return flowIdsIn(graph, catalog).some(
        (id) => id === targetId || flowHolds(catalog, id, targetId, seen),
    );
}

/** The flows of the library that hold the flow `flowId` on their map. */
export function flowsHolding(catalog: PipelineCatalog, flowId: string): string[] {
    return [...catalog.blocks.entries()].flatMap(([id, block]) =>
        id !== flowId &&
        block.kind === 'subpipeline' &&
        block.graph !== undefined &&
        block.graph.nodes.some(
            (node) => node.kind === PipelineNodeKind.enum.block && node.blockId === flowId,
        )
            ? [id]
            : [],
    );
}

/** What a sub-pipeline's rules read of its settings. */
export interface SubPipelineShape {
    readonly inputs: readonly Pick<BlockInput, 'name'>[];
    readonly outputs: readonly SubPipelineOutput[];
    readonly graph: PipelineGraph;
    readonly usableAsTool: boolean;
}

/**
 * Everything wrong with a sub-pipeline, in a stable order: its map's rules (it starts at its
 * one Input node, has no Start or Done, and holds no sub-pipeline), each output finished by an
 * Output node with its fields read from blocks before it, and, when agents call it as a tool,
 * only library blocks and conditions.
 */
export function subPipelineProblems(
    subpipeline: SubPipelineShape,
    catalog: PipelineCatalog,
    selfId: string | null = null,
): PipelineProblem[] {
    const inner: PipelineCatalog = {
        ...catalog,
        inputNames: subpipeline.inputs.map(({ name }) => name),
    };
    const graph = subpipeline.graph;
    const problems = mapProblems(graph, inner, {
        selfId,
        toolSafe: subpipeline.usableAsTool,
        heldByFlow: selfId !== null && flowsHolding(catalog, selfId).length > 0,
    });
    const outputNodes = graph.nodes.filter(
        (node): node is Extract<PipelineNode, { kind: 'output' }> =>
            node.kind === PipelineNodeKind.enum.output,
    );
    const keys = new Set(subpipeline.outputs.map(({ key }) => key));
    for (const node of outputNodes) {
        if (!keys.has(node.output)) {
            problems.push({ code: 'unknownSubOutput', nodeId: node.id, output: node.output });
        }
    }
    const byTitle = new Map<string, PipelineNode>();
    for (const node of graph.nodes) {
        const title = nodeTitle(node)?.trim().toLowerCase();
        if (title !== undefined && !byTitle.has(title)) byTitle.set(title, node);
    }
    for (const output of subpipeline.outputs) {
        const ends = outputNodes.filter((node) => node.output === output.key);
        if (ends.length === 0) {
            problems.push({ code: 'outputNotReached', output: output.key });
            continue;
        }
        const upstream = new Set(ends.flatMap((node) => [...upstreamOf(graph, node.id)]));
        for (const field of output.fields) {
            for (const { ref, title, field: name } of refsIn(field.source)) {
                const target = byTitle.get(title.toLowerCase());
                const at = { nodeId: ends[0]?.id, output: output.key, ref };
                if (target === undefined) problems.push({ code: 'unknownRef', ...at });
                else if (!upstream.has(target.id)) problems.push({ code: 'refNotUpstream', ...at });
                else if (!nodeRefFields(target, inner).includes(name)) {
                    problems.push({ code: 'unknownField', ...at });
                }
            }
        }
    }
    return problems;
}

/**
 * The rules of a map: a project's pipeline (`sub` null), which enters at Start, or a
 * sub-pipeline's, which enters at its Input node.
 */
function mapProblems(
    graph: PipelineGraph,
    catalog: PipelineCatalog,
    sub: SubPipelineScope | null,
): PipelineProblem[] {
    const problems: PipelineProblem[] = [];
    const byId = new Map(graph.nodes.map((node) => [node.id, node]));

    const rootKind = sub === null ? PipelineNodeKind.enum.start : PipelineNodeKind.enum.input;
    const starts = graph.nodes.filter(({ kind }) => kind === rootKind);
    if (starts.length === 0) problems.push({ code: sub === null ? 'noStart' : 'noInput' });
    starts
        .slice(1)
        .forEach(({ id }) =>
            problems.push({ code: sub === null ? 'manyStarts' : 'manyInputs', nodeId: id }),
        );
    const notHere: readonly PipelineNode['kind'][] =
        sub === null
            ? [PipelineNodeKind.enum.input, PipelineNodeKind.enum.output]
            : [PipelineNodeKind.enum.start, PipelineNodeKind.enum.done];
    for (const node of graph.nodes) {
        if (notHere.includes(node.kind)) problems.push({ code: 'notAllowedHere', nodeId: node.id });
        if (
            sub?.toolSafe === true &&
            (node.kind === PipelineNodeKind.enum.agent ||
                node.kind === PipelineNodeKind.enum.person ||
                node.kind === PipelineNodeKind.enum.push ||
                node.kind === PipelineNodeKind.enum.wait)
        ) {
            problems.push({ code: 'notToolSafe', nodeId: node.id });
        }
    }

    // Wires: both ends on the map, from an output the block has, one target per output.
    const targetsOf = new Map<string, number>();
    for (const edge of graph.edges) {
        const source = byId.get(edge.source);
        if (source === undefined || !byId.has(edge.target)) {
            problems.push({ code: 'unknownNode', edgeId: edge.id, nodeId: edge.source });
            continue;
        }
        if (!nodeOutputs(source, catalog).some(({ key }) => key === edge.sourceOutput)) {
            problems.push({
                code: 'unknownOutput',
                edgeId: edge.id,
                nodeId: edge.source,
                output: edge.sourceOutput,
            });
            continue;
        }
        const key = `${edge.source}\u0000${edge.sourceOutput}`;
        const count = (targetsOf.get(key) ?? 0) + 1;
        targetsOf.set(key, count);
        if (count === 2) {
            problems.push({
                code: 'outputManyTargets',
                edgeId: edge.id,
                nodeId: edge.source,
                output: edge.sourceOutput,
            });
        }
    }

    // Every block reachable from the one Start.
    const start = starts[0];
    if (start !== undefined) {
        const reached = reachableFrom(graph, start.id);
        for (const node of graph.nodes) {
            if (!reached.has(node.id) && node.kind !== rootKind) {
                problems.push({ code: 'unreachable', nodeId: node.id });
            }
        }
    }

    // What the library holds.
    for (const node of graph.nodes) {
        if (node.kind === PipelineNodeKind.enum.agent) {
            if (node.repoAgent !== null) {
                // Its file is read from the ticket's branch when it runs; here only its
                // repository is checked, on a project's pipeline (flows run in any project).
                const keys = sub === null ? catalog.repositoryKeys : undefined;
                if (keys !== undefined && !keys.has(node.repoAgent.repoKey)) {
                    problems.push({
                        code: 'unknownAgentRepository',
                        nodeId: node.id,
                        ref: node.repoAgent.repoKey,
                    });
                }
            } else if (node.machineAgent !== null) {
                // A machine's agent file is read on the worker that runs the step; which workers
                // have it is shown beside the block, not a problem of the map.
            } else if (node.agentId === null) {
                problems.push({ code: 'agentMissing', nodeId: node.id });
            } else if (!catalog.agentIds.has(node.agentId)) {
                problems.push({ code: 'unknownAgent', nodeId: node.id });
            }
            node.extraTools
                .filter((id) => !catalog.blocks.has(id))
                .forEach(() => problems.push({ code: 'unknownBlock', nodeId: node.id }));
        }
        if (node.kind === PipelineNodeKind.enum.block) {
            if (node.blockId === null) {
                problems.push({ code: 'flowMissing', nodeId: node.id });
                continue;
            }
            const block = catalog.blocks.get(node.blockId);
            const self = sub !== null && node.blockId === sub.selfId;
            if (block === undefined && !self) {
                problems.push({ code: 'unknownBlock', nodeId: node.id });
            } else if (self || block?.kind === 'subpipeline') {
                problems.push(...flowNodeProblems(node.id, node.blockId, catalog, sub));
            }
        }
        if (node.kind === PipelineNodeKind.enum.person) {
            // `note` and `answeredBy` are the block's own: a person never fills them in.
            const builtIn: ReadonlySet<string> = new Set(PERSON_BUILT_IN_FIELDS);
            for (const output of node.outputs) {
                for (const { name } of output.fields) {
                    if (builtIn.has(name)) {
                        problems.push({
                            code: 'reservedField',
                            nodeId: node.id,
                            output: output.key,
                            ref: name,
                        });
                    }
                }
            }
        }
        if (node.kind === PipelineNodeKind.enum.condition) {
            const keys = node.branches.map(({ key }) => key);
            keys.forEach((key, index) => {
                if (key === CONDITION_OTHER_KEY || keys.indexOf(key) !== index) {
                    problems.push({ code: 'duplicateBranch', nodeId: node.id, output: key });
                }
            });
        }
    }

    // One block per title, so references name one block.
    const byTitle = new Map<string, PipelineNode[]>();
    for (const node of graph.nodes) {
        const title = nodeTitle(node)?.trim().toLowerCase();
        if (title === undefined) continue;
        byTitle.set(title, [...(byTitle.get(title) ?? []), node]);
    }
    for (const nodes of byTitle.values()) {
        nodes.slice(1).forEach(({ id, kind }) =>
            problems.push({
                code: 'duplicateTitle',
                nodeId: kind === rootKind ? (nodes[0]?.id ?? id) : id,
            }),
        );
    }

    // References: to a block that comes before, and a field one of its outputs has.
    for (const node of graph.nodes) {
        const refs = refsIn(nodeTexts(node).join('\n'));
        if (refs.length === 0) continue;
        const upstream = upstreamOf(graph, node.id);
        for (const { ref, title, field } of refs) {
            const matches = byTitle.get(title.toLowerCase()) ?? [];
            const target = matches[0];
            if (target === undefined) {
                problems.push({ code: 'unknownRef', nodeId: node.id, ref });
            } else if (!upstream.has(target.id)) {
                problems.push({ code: 'refNotUpstream', nodeId: node.id, ref });
            } else if (!nodeRefFields(target, catalog).includes(field)) {
                problems.push({ code: 'unknownField', nodeId: node.id, ref });
            }
        }
    }

    // Repositories: a project's pipeline names only the project's (flows are checked when
    // they run, in whichever project that is).
    const repositoryKeys = sub === null ? catalog.repositoryKeys : undefined;
    if (repositoryKeys !== undefined) {
        for (const use of repositoryUsesOf(graph)) {
            if (!repositoryKeys.has(use.repositoryKey)) {
                problems.push({
                    code: 'unknownRepository',
                    nodeId: use.nodeId,
                    ref: use.repositoryKey,
                });
            }
        }
    }

    // Repository choices: specific needs a repository, data a reference to one list.
    for (const node of graph.nodes) {
        if (
            node.kind !== PipelineNodeKind.enum.agent &&
            node.kind !== PipelineNodeKind.enum.block
        ) {
            continue;
        }
        const repos = node.repos;
        if (repos === null) continue;
        const [only] = refsIn(repos.ref);
        if (
            (repos.source === 'specific' && repos.keys.length === 0) ||
            (repos.source === 'data' && (only === undefined || only.ref !== repos.ref.trim()))
        ) {
            problems.push({ code: 'repositoryChoice', nodeId: node.id });
        }
    }

    // Built-in blocks: a push with repositories to push, a CI wait after a push, a webhook wait
    // with its URL and conditions that read.
    for (const node of graph.nodes) {
        if (
            node.kind === PipelineNodeKind.enum.push &&
            node.repositories === 'picked' &&
            node.repositoryKeys.length === 0
        ) {
            problems.push({ code: 'pushNoRepositories', nodeId: node.id });
        }
        if (node.kind === PipelineNodeKind.enum.wait) problems.push(...waitProblems(graph, node));
    }

    // Agent blocks: milestones, rules and checks that fit the agent, the blocks and the outputs.
    for (const node of graph.nodes) {
        if (node.kind !== PipelineNodeKind.enum.agent) continue;
        problems.push(...agentNodeProblems(node, catalog));
    }

    // A wire that goes back has a "max" of at least 1.
    const loops = loopEdgeIds(graph);
    for (const edge of graph.edges) {
        if (loops.has(edge.id) && (edge.maxLoops === null || edge.maxLoops < 1)) {
            problems.push({
                code: 'loopMax',
                edgeId: edge.id,
                nodeId: edge.source,
                output: edge.sourceOutput,
            });
        }
    }
    return problems;
}

/** What is wrong with a Wait block: a CI wait needs a push before it, a webhook its URL. */
function waitProblems(graph: PipelineGraph, node: WaitNode): PipelineProblem[] {
    if (node.mode === 'ci') {
        const upstream = upstreamOf(graph, node.id);
        const pushed = graph.nodes.some(
            (one) => one.kind === PipelineNodeKind.enum.push && upstream.has(one.id),
        );
        return pushed ? [] : [{ code: 'waitNeedsPush', nodeId: node.id }];
    }
    if (node.mode === 'subTickets') {
        if (node.subTicketsFrom === null) return [];
        const from = graph.nodes.find(({ id }) => id === node.subTicketsFrom);
        return from?.kind === PipelineNodeKind.enum.agent && from.maySplit
            ? []
            : [{ code: 'waitSubTickets', nodeId: node.id }];
    }
    if (node.mode !== 'webhook') return [];
    const problems: PipelineProblem[] = [];
    if (node.hookToken === null) problems.push({ code: 'waitHook', nodeId: node.id });
    if (parseJsonPath(node.matchPath) === null) {
        problems.push({ code: 'waitHook', nodeId: node.id, ref: node.matchPath });
    }
    for (const branch of node.branches) {
        if (!isJsonCondition(branch.expression)) {
            problems.push({
                code: 'waitHook',
                nodeId: node.id,
                output: branch.key,
                ref: branch.expression,
            });
        }
    }
    const keys = node.branches.map(({ key }) => key);
    keys.forEach((key, index) => {
        if (
            key === FAILED_OUTPUT_KEY ||
            key === WAIT_OUTPUT_TIMED_OUT ||
            keys.indexOf(key) !== index
        ) {
            problems.push({ code: 'duplicateBranch', nodeId: node.id, output: key });
        }
    });
    for (const field of node.fields) {
        if (parseJsonPath(field.path) === null) {
            problems.push({ code: 'waitHook', nodeId: node.id, ref: field.path });
        }
    }
    return problems;
}

/**
 * What is wrong with a flow on a map: a flow that holds itself (`flowCycle`), flows nested
 * deeper than main map → flow → flow (`flowTooDeep`), or a flow inside a flow agents call as a
 * tool (`notToolSafe`).
 */
function flowNodeProblems(
    nodeId: string,
    flowId: string,
    catalog: PipelineCatalog,
    sub: SubPipelineScope | null,
): PipelineProblem[] {
    if (sub !== null && sub.toolSafe) return [{ code: 'notToolSafe', nodeId }];
    const selfId = sub?.selfId ?? null;
    if (selfId !== null && (flowId === selfId || flowHolds(catalog, flowId, selfId))) {
        return [{ code: 'flowCycle', nodeId }];
    }
    // The level the flow sits at: 1 on the main map, 2 inside a flow.
    const level = sub === null ? 1 : 2;
    if (sub?.heldByFlow === true || level - 1 + flowLevels(catalog, flowId) > MAX_FLOW_DEPTH) {
        return [{ code: 'flowTooDeep', nodeId }];
    }
    return [];
}

/** What is wrong with an agent block's milestones, rules and checks. */
function agentNodeProblems(node: AgentNode, catalog: PipelineCatalog): PipelineProblem[] {
    const problems: PipelineProblem[] = [];
    const agent = node.agentId === null ? undefined : catalog.agents?.get(node.agentId);
    const all = agentNodeRules(node, agent);
    const agentKeys = new Set((agent?.milestones ?? []).map(({ key }) => key));
    node.milestones
        .filter(({ key }) => agentKeys.has(key))
        .forEach(({ key }) =>
            problems.push({ code: 'duplicateMilestone', nodeId: node.id, ref: key }),
        );
    for (const issue of ruleIssues(node, all.milestones)) {
        const code =
            issue.reason === 'unknownMilestoneField'
                ? 'unknownMilestoneField'
                : issue.reason === 'unknownMilestone'
                  ? 'unknownMilestone'
                  : issue.reason === 'duplicateMilestone'
                    ? 'duplicateMilestone'
                    : null;
        if (code !== null) problems.push({ code, nodeId: node.id, ref: issue.ref });
    }
    for (const rule of node.rules) {
        const block = catalog.blocks.get(rule.blockId);
        if (block === undefined) {
            problems.push({ code: 'unknownBlock', nodeId: node.id });
            continue;
        }
        rule.inputs
            .filter(({ name }) => !block.inputs.some((input) => input.name === name))
            .forEach(({ name }) =>
                problems.push({ code: 'unknownRuleInput', nodeId: node.id, ref: name }),
            );
    }
    // The block's own checks name its outputs; its agent's apply only to outputs it has.
    const outputs = new Map(node.outputs.map((output) => [output.key, output]));
    const checkProblems = (check: AgentCheck, own: boolean) => {
        if (check.kind === AgentCheckKind.enum.script) {
            const block = catalog.blocks.get(check.blockId);
            if (block === undefined) problems.push({ code: 'unknownBlock', nodeId: node.id });
            else if (block.kind !== 'script') {
                problems.push({ code: 'checkNotScript', nodeId: node.id, ref: block.name });
            }
            return;
        }
        const output = outputs.get(check.output);
        if (output === undefined) {
            if (own)
                problems.push({
                    code: 'unknownCheckOutput',
                    nodeId: node.id,
                    output: check.output,
                });
            return;
        }
        if (check.kind === AgentCheckKind.enum.fields) {
            check.fields
                .filter((field) => !output.fields.some(({ name }) => name === field))
                .forEach((field) =>
                    problems.push({
                        code: 'unknownCheckField',
                        nodeId: node.id,
                        output: output.key,
                        ref: field,
                    }),
                );
        }
    };
    (agent?.checks ?? []).forEach((check) => checkProblems(check, false));
    node.checks.forEach((check) => checkProblems(check, true));
    return problems;
}

/** The `@milestone.<field>` references of a rule's inputs, for the map's inspector. */
export const ruleRefs = (rule: AgentRule): string[] => [
    ...new Set(rule.inputs.flatMap(({ value }) => milestoneRefsIn(value))),
];

/** What the default pipeline needs of the workspace's agents. */
export interface DefaultPipelineAgent {
    readonly id: string;
    readonly template: AgentTemplate | null;
}

/** The vertical distance between two blocks of the default pipeline, in map units. */
const DEFAULT_ROW = 170;

/**
 * The "Simple" starter map: When · Ticket created → Write spec → Write
 * code → Review code → Done, where "Needs fixes" goes back to Write code at most twice. Each
 * agent block runs the workspace's copy of the Landed agent for it, when it has one; otherwise
 * its agent is left to pick.
 */
export function defaultPipelineGraph(agents: readonly DefaultPipelineAgent[]): PipelineGraph {
    const agentOf = (template: AgentTemplate) =>
        agents.find((agent) => agent.template === template)?.id ?? null;
    const row = (index: number) => ({ x: 0, y: index * DEFAULT_ROW });
    return {
        nodes: [
            {
                id: 'start',
                kind: PipelineNodeKind.enum.start,
                position: { x: 60, y: 0 },
                trigger: 'ticketCreated',
            },
            {
                id: 'write-spec',
                kind: PipelineNodeKind.enum.agent,
                position: row(1),
                title: 'Write spec',
                agentId: agentOf('spec-writer'),
                repoAgent: null,
                machineAgent: null,
                instructions:
                    'Write the spec for this ticket: what changes for the user, acceptance criteria and the files to change.',
                inputs: ['@Ticket.title', '@Ticket.description'],
                lastRunNotes: false,
                extraTools: [],
                milestones: [],
                rules: [],
                checks: [],
                repositories: null,
                repos: null,
                memories: [],
                canSaveMemories: false,
                maySplit: false,
                mayUpdateTicket: false,
                outputs: [
                    {
                        key: 'ready',
                        label: 'Ready',
                        fields: [{ name: 'spec', description: 'The spec, in Markdown.' }],
                    },
                ],
            },
            {
                id: 'write-code',
                kind: PipelineNodeKind.enum.agent,
                position: row(2),
                title: 'Write code',
                agentId: agentOf('coder'),
                repoAgent: null,
                machineAgent: null,
                instructions:
                    'Implement the spec on the ticket branch and keep the tests passing. Commit when done.',
                inputs: ['@Write spec.spec'],
                lastRunNotes: true,
                extraTools: [],
                milestones: [],
                rules: [],
                checks: [],
                repositories: null,
                repos: null,
                memories: [],
                canSaveMemories: false,
                maySplit: false,
                mayUpdateTicket: false,
                // A coder reads the tests that will check it, never changes them.
                tests: { access: 'read', run: null, writes: false },
                outputs: [
                    {
                        key: 'done',
                        label: 'Done',
                        fields: [
                            { name: 'summary', description: 'What changed, in a few lines.' },
                            { name: 'files', description: 'How many files changed.' },
                        ],
                    },
                ],
            },
            {
                id: 'review-code',
                kind: PipelineNodeKind.enum.agent,
                position: row(3),
                title: 'Review code',
                agentId: agentOf('reviewer'),
                repoAgent: null,
                machineAgent: null,
                instructions:
                    'Review the change against the spec. Approve it, or say what needs fixing.',
                inputs: ['@Write spec.spec', '@Write code.summary'],
                lastRunNotes: false,
                extraTools: [],
                milestones: [],
                rules: [],
                checks: [],
                repositories: null,
                repos: null,
                memories: [],
                canSaveMemories: false,
                maySplit: false,
                mayUpdateTicket: false,
                outputs: [
                    {
                        key: 'needs_fixes',
                        label: 'Needs fixes',
                        fields: [{ name: 'notes', description: 'What to fix.' }],
                    },
                    { key: 'approved', label: 'Approved', fields: [] },
                ],
            },
            { id: 'done', kind: PipelineNodeKind.enum.done, position: { x: 95, y: row(4).y } },
        ],
        edges: [
            edge('start', START_OUTPUT_KEY, 'write-spec'),
            edge('write-spec', 'ready', 'write-code'),
            edge('write-code', 'done', 'review-code'),
            {
                ...edge('review-code', 'needs_fixes', 'write-code'),
                maxLoops: DEFAULT_PIPELINE_LOOPS,
            },
            edge('review-code', 'approved', 'done'),
        ],
    };
}

/**
 * The map a project starts with until its pipeline is saved: only the entry point ("When ·
 * Ticket created"), with nothing wired to it yet. It may be saved as it is; a ticket on it
 * stops at once (`noBlocks`).
 */
export function emptyPipelineGraph(): PipelineGraph {
    return {
        nodes: [
            {
                id: 'start',
                kind: PipelineNodeKind.enum.start,
                position: { x: 0, y: 0 },
                trigger: 'ticketCreated',
            },
        ],
        edges: [],
    };
}

/**
 * Whether a ticket on this map reaches a block after the entry point: some wire leaves it for
 * a block on the map.
 */
export function hasBlockAfterStart(graph: PipelineGraph): boolean {
    const ids = new Set(graph.nodes.map(({ id }) => id));
    const start = graph.nodes.find(({ kind }) => kind === PipelineNodeKind.enum.start);
    return (
        start !== undefined &&
        graph.edges.some(({ source, target }) => source === start.id && ids.has(target))
    );
}

/** The starter maps offered from "Start from a template": `simple`, `triage` or `codeCi`. */
export type StarterPipeline = 'simple' | 'triage' | 'codeCi';

/**
 * The "Triage and flows" starter: New ticket → "Type?", a condition on `@Ticket.type` with
 * the outputs Bug, Feature and Other; Bug and Feature go to a flow block whose flow is left to
 * pick ("Pick a flow"), Other to a Triage agent block; each ends at Done.
 */
export function triagePipelineGraph(agents: readonly DefaultPipelineAgent[]): PipelineGraph {
    const reviewer = agents.find((agent) => agent.template === 'reviewer')?.id ?? null;
    const flow = (id: string, title: string, x: number) => ({
        id,
        kind: PipelineNodeKind.enum.block,
        position: { x, y: 2 * DEFAULT_ROW },
        title,
        blockId: null,
        inputs: [],
        repository: null,
        repos: null,
    });
    return {
        nodes: [
            {
                id: 'start',
                kind: PipelineNodeKind.enum.start,
                position: { x: 340, y: 0 },
                trigger: 'ticketCreated',
            },
            {
                id: 'type',
                kind: PipelineNodeKind.enum.condition,
                position: { x: 240, y: DEFAULT_ROW },
                title: 'Type?',
                expression: '',
                branches: [
                    { key: 'bug', label: 'Bug', expression: '@Ticket.type == "Bug"' },
                    { key: 'feature', label: 'Feature', expression: '@Ticket.type == "Feature"' },
                ],
            },
            flow('bug-flow', 'Bug flow', 0),
            flow('feature-flow', 'Feature flow', 280),
            {
                id: 'triage',
                kind: PipelineNodeKind.enum.agent,
                position: { x: 560, y: 2 * DEFAULT_ROW },
                title: 'Triage',
                agentId: reviewer,
                repoAgent: null,
                machineAgent: null,
                instructions:
                    'Read the ticket and say what it is and what should happen next, in a few lines.',
                inputs: ['@Ticket.title', '@Ticket.description'],
                lastRunNotes: false,
                extraTools: [],
                milestones: [],
                rules: [],
                checks: [],
                repositories: null,
                repos: null,
                memories: [],
                canSaveMemories: false,
                maySplit: false,
                mayUpdateTicket: false,
                outputs: [
                    {
                        key: 'triaged',
                        label: 'Triaged',
                        fields: [{ name: 'summary', description: 'What the ticket is.' }],
                    },
                ],
            },
            {
                id: 'done',
                kind: PipelineNodeKind.enum.done,
                position: { x: 375, y: 3 * DEFAULT_ROW + 40 },
            },
        ],
        edges: [
            edge('start', START_OUTPUT_KEY, 'type'),
            edge('type', 'bug', 'bug-flow'),
            edge('type', 'feature', 'feature-flow'),
            edge('type', CONDITION_OTHER_KEY, 'triage'),
            edge('bug-flow', FLOW_NEXT_KEY, 'done'),
            edge('feature-flow', FLOW_NEXT_KEY, 'done'),
            edge('triage', 'triaged', 'done'),
        ],
    };
}

/** A Push & PR block as it is added: changed repositories, a draft pull request. */
export function newPushNode(
    id: string,
    position: PipelineNode['position'],
    title: string,
): PushNode {
    return {
        id,
        kind: PipelineNodeKind.enum.push,
        position,
        title,
        repositories: 'changed',
        repositoryKeys: [],
        remote: DEFAULT_PUSH_REMOTE,
        openPr: true,
        draft: true,
        prTitle: DEFAULT_PR_TITLE,
        prBody: DEFAULT_PR_BODY,
        tokenSecret: DEFAULT_GITHUB_TOKEN_SECRET,
    };
}

/** A Wait block as it is added: waiting for CI, polling every 30 s for up to an hour. */
export function newWaitNode(
    id: string,
    position: PipelineNode['position'],
    title: string,
): WaitNode {
    return {
        id,
        kind: PipelineNodeKind.enum.wait,
        position,
        title,
        mode: 'ci',
        workflows: [],
        pollSeconds: DEFAULT_WAIT_POLL_SECONDS,
        timeoutSeconds: DEFAULT_WAIT_TIMEOUT_SECONDS,
        tokenSecret: DEFAULT_GITHUB_TOKEN_SECRET,
        hookToken: null,
        matchPath: '$.branch',
        branches: [
            { key: WAIT_OUTPUT_PASSED, label: 'Passed', expression: '$.conclusion == "success"' },
        ],
        fields: [],
        timerSeconds: DEFAULT_WAIT_TIMER_SECONDS,
        subTicketsFrom: null,
    };
}

/** What a map may want to change, without keeping a ticket from starting. */
export type PipelineWarningCode = 'splitWithoutWait';

/** One warning of a map, with the block it is about. */
export interface PipelineWarning {
    readonly code: PipelineWarningCode;
    readonly nodeId: string;
}

/**
 * The map's warnings: an agent block that may split into sub-tickets with no Wait on
 * sub-tickets after it (`splitWithoutWait`): its sub-tickets run, but nothing waits for them
 * or merges their work.
 */
export function pipelineWarnings(graph: PipelineGraph): PipelineWarning[] {
    const warnings: PipelineWarning[] = [];
    const waits = graph.nodes.filter(
        (node): node is WaitNode =>
            node.kind === PipelineNodeKind.enum.wait && node.mode === 'subTickets',
    );
    for (const node of graph.nodes) {
        if (node.kind !== PipelineNodeKind.enum.agent || !node.maySplit) continue;
        const waited = waits.some(
            (wait) =>
                (wait.subTicketsFrom === null || wait.subTicketsFrom === node.id) &&
                upstreamOf(graph, wait.id).has(node.id),
        );
        if (!waited) warnings.push({ code: 'splitWithoutWait', nodeId: node.id });
    }
    return warnings;
}

/**
 * The "Code + CI" starter: When → Write code → Push & PR → Wait for CI; Passed → Review →
 * Done, Failed → Fix CI (which reads the failed jobs and their log) → back to Push & PR, at
 * most 3 times. Agents run the workspace's copy of the Landed agent for them when it has one;
 * otherwise they are left to pick.
 */
export function codeCiPipelineGraph(agents: readonly DefaultPipelineAgent[]): PipelineGraph {
    const agentOf = (template: AgentTemplate) =>
        agents.find((agent) => agent.template === template)?.id ?? null;
    const agentNode = (
        id: string,
        title: string,
        position: PipelineNode['position'],
        agentId: string | null,
        instructions: string,
        inputs: string[],
        outputs: AgentNode['outputs'],
    ): AgentNode => ({
        id,
        kind: PipelineNodeKind.enum.agent,
        position,
        title,
        agentId,
        repoAgent: null,
        machineAgent: null,
        instructions,
        inputs,
        lastRunNotes: true,
        extraTools: [],
        milestones: [],
        rules: [],
        checks: [],
        repositories: null,
        repos: null,
        memories: [],
        canSaveMemories: false,
        maySplit: false,
        mayUpdateTicket: false,
        // Coders read the tests that will check them, never change them.
        ...(title === 'Write code' || title === 'Fix CI'
            ? { tests: { access: 'read' as const, run: null, writes: false } }
            : {}),
        outputs,
    });
    const done = (summary: string) => [
        { key: 'done', label: 'Done', fields: [{ name: 'summary', description: summary }] },
    ];
    return {
        nodes: [
            {
                id: 'start',
                kind: PipelineNodeKind.enum.start,
                position: { x: 60, y: 0 },
                trigger: 'ticketCreated',
            },
            agentNode(
                'write-code',
                'Write code',
                { x: 0, y: DEFAULT_ROW },
                agentOf('coder'),
                'Implement the ticket on the ticket branch and keep the tests passing. Commit when done.',
                ['@Ticket.title', '@Ticket.description'],
                done('What changed, in a few lines.'),
            ),
            newPushNode('push', { x: -20, y: 2 * DEFAULT_ROW }, 'Push & PR'),
            newWaitNode('wait-ci', { x: -20, y: 3 * DEFAULT_ROW }, 'Wait for CI'),
            agentNode(
                'review',
                'Review',
                { x: -200, y: 4 * DEFAULT_ROW + 20 },
                agentOf('reviewer'),
                'CI passed. Review the change on the pull request and say whether it is ready.',
                ['@Write code.summary', '@Push & PR.prs'],
                done('The review, in a few lines.'),
            ),
            agentNode(
                'fix-ci',
                'Fix CI',
                { x: 260, y: 4 * DEFAULT_ROW + 20 },
                agentOf('coder'),
                'CI failed on the pushed branch. Read the failed jobs and their log, fix the cause and commit.',
                ['@Wait for CI.failedJobs', '@Wait for CI.log'],
                done('What was fixed, in a few lines.'),
            ),
            {
                id: 'done',
                kind: PipelineNodeKind.enum.done,
                position: { x: -105, y: 5 * DEFAULT_ROW + 60 },
            },
        ],
        edges: [
            edge('start', START_OUTPUT_KEY, 'write-code'),
            edge('write-code', 'done', 'push'),
            edge('push', PUSH_OUTPUT_PUSHED, 'wait-ci'),
            edge('wait-ci', WAIT_OUTPUT_PASSED, 'review'),
            edge('wait-ci', FAILED_OUTPUT_KEY, 'fix-ci'),
            { ...edge('fix-ci', 'done', 'push'), maxLoops: 3 },
            edge('review', 'done', 'done'),
        ],
    };
}

function edge(source: string, sourceOutput: string, target: string): PipelineEdge {
    return {
        id: `${source}--${sourceOutput}`,
        source,
        sourceOutput,
        target,
        maxLoops: null,
        returnMode: 'fresh',
    };
}
