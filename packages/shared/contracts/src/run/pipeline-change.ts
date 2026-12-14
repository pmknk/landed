import { z } from 'zod';
import { BlockName } from '../library/block-base';
import {
    MachineAgentRef,
    RepoAgentRef,
    DEFAULT_PIPELINE_LOOPS,
    MAX_PIPELINE_LIST_LENGTH,
    MAX_PIPELINE_LOOPS,
    MAX_PIPELINE_TEXT_LENGTH,
    PipelineNodeKind,
    PipelineTitle,
    ReturnMode,
    type AgentNode,
    type LibraryBlockNode,
    type PersonNode,
    type PipelineEdge,
    type PipelineGraph,
    type PipelineNode,
    type PipelineOutput,
} from '../pipeline/pipeline.schema';
import {
    loopEdgeIds,
    nodeOutputs,
    nodeTitle,
    PERSON_ANSWERED_KEY,
    PERSON_CANCEL_KEY,
    upstreamOf,
    type PipelineCatalog,
} from '../pipeline/pipeline-rules';

// A change Ask AI proposes to one pipeline: a list of operations on its map (add or remove a
// block, add, change or remove a wire, change a block's settings). Nothing is saved by it: the
// worker checks it against the pipeline as it is when Claude suggests it (the API answers what
// does not fit, so Claude can try again), the chat card draws the map with it applied, and
// "Open in editor" applies it to the editor's map, unsaved, for the person to check and save.
// Blocks are named by their id on the map or by their title (case aside); `When` is the entry
// point and `Done` the first Done block. Outputs are named by key or label.

/** How many operations one change may hold. */
export const MAX_PIPELINE_CHANGE_OPS = 40;

/**
 * A temporary name Claude gives an item another suggestion of the same answer creates
 * (`new-agent-1`), so a later step can use it before it exists.
 */
export const ChatItemRef = z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[A-Za-z0-9_-]+$/);
export type ChatItemRef = z.infer<typeof ChatItemRef>;

/** What a new block is: an agent, a person, a library block (HTTP, script, MCP) or a flow. */
export const ChangeBlockType = z.enum(['agent', 'person', 'block', 'flow']);
export type ChangeBlockType = z.infer<typeof ChangeBlockType>;

/** One way a new agent or person block can finish, by its label (and key, made from it). */
const ChangeOutput = z.object({
    key: BlockName.optional(),
    label: z.string().trim().min(1).max(40),
    /** The fields it hands on, by name. */
    fields: z.array(BlockName).max(MAX_PIPELINE_LIST_LENGTH).default([]),
});
export type ChangeOutput = z.infer<typeof ChangeOutput>;

/**
 * The agent an agent block runs, wherever it lives: a Landed agent by id (from list_agents), a
 * repository's agent file (`<repo>/.claude/agents/<name>.md`), a machine's agent file
 * (`~/.claude/agents/<name>.md` on a worker) or an agent another step of the same change set
 * creates, by its `ref`.
 */
export const AgentPick = z.union([
    z.strictObject({ landedId: z.uuid() }),
    z.strictObject({ repo: RepoAgentRef }),
    z.strictObject({ machine: MachineAgentRef }),
    z.strictObject({ ref: ChatItemRef }),
]);
export type AgentPick = z.infer<typeof AgentPick>;

/** A block on the map: its id or its title (`When`, `Done` for those two). */
const BlockRef = z.string().trim().min(1).max(80);

const text = z.string().max(MAX_PIPELINE_TEXT_LENGTH);

/** One operation of a pipeline change. */
export const PipelineChangeOp = z.discriminatedUnion('op', [
    z.object({
        op: z.literal('addBlock'),
        /** The new block's id, so wires of this change can name it; made from its title if not. */
        id: z
            .string()
            .trim()
            .max(40)
            .regex(/^[A-Za-z0-9_-]*$/)
            .optional(),
        type: ChangeBlockType,
        title: PipelineTitle,
        /** Agent: an agent of the library, by id (from list_agents). */
        agentId: z.uuid().optional(),
        /** Agent: an agent a step before this one creates, by its `ref`. */
        agentRef: ChatItemRef.optional(),
        /** Agent: the agent wherever it lives (Landed, a repository, a machine, a ref). */
        agent: AgentPick.optional(),
        /** Library block or flow: by id (from list_blocks / list_flows). */
        blockId: z.uuid().optional(),
        /** Library block or flow a step before this one creates, by its `ref`. */
        blockRef: ChatItemRef.optional(),
        /** Agent: the task; person: the question. */
        instructions: text.optional(),
        /** Person: who answers, as a role. */
        who: z.string().trim().max(40).optional(),
        /** Agent or person: how it can finish; an agent gets Done, a person Answered/Cancel. */
        outputs: z.array(ChangeOutput).min(1).max(MAX_PIPELINE_LIST_LENGTH).optional(),
        /** Agent: the upstream fields it reads, as `@<title>.<field>`. */
        inputs: z.array(z.string().trim().max(120)).max(MAX_PIPELINE_LIST_LENGTH).optional(),
    }),
    z.object({ op: z.literal('removeBlock'), block: BlockRef }),
    z.object({
        op: z.literal('addWire'),
        from: BlockRef,
        /** The output of `from`, by key or label. */
        output: z.string().trim().min(1).max(60),
        to: BlockRef,
        /** A wire that goes back: the most times a ticket may follow it. */
        maxLoops: z.number().int().min(1).max(MAX_PIPELINE_LOOPS).nullable().optional(),
        returnMode: ReturnMode.optional(),
    }),
    z.object({
        op: z.literal('changeWire'),
        from: BlockRef,
        output: z.string().trim().min(1).max(60),
        to: BlockRef.optional(),
        maxLoops: z.number().int().min(1).max(MAX_PIPELINE_LOOPS).nullable().optional(),
        returnMode: ReturnMode.optional(),
    }),
    z.object({
        op: z.literal('removeWire'),
        from: BlockRef,
        output: z.string().trim().min(1).max(60),
    }),
    z.object({
        op: z.literal('changeBlock'),
        block: BlockRef,
        title: PipelineTitle.optional(),
        agentId: z.uuid().optional(),
        agentRef: ChatItemRef.optional(),
        agent: AgentPick.optional(),
        blockId: z.uuid().optional(),
        blockRef: ChatItemRef.optional(),
        instructions: text.optional(),
        who: z.string().trim().max(40).optional(),
        outputs: z.array(ChangeOutput).min(1).max(MAX_PIPELINE_LIST_LENGTH).optional(),
        inputs: z.array(z.string().trim().max(120)).max(MAX_PIPELINE_LIST_LENGTH).optional(),
    }),
]);
export type PipelineChangeOp = z.infer<typeof PipelineChangeOp>;

/** How a block or a wire comes out of a change: added, or changed. */
export const ChangeMark = { New: 'new', Changed: 'changed' } as const;
export type ChangeMark = (typeof ChangeMark)[keyof typeof ChangeMark];

/** What one applied operation did, for the list of changes a card and the editor show. */
export type PipelineChangeNote =
    | {
          readonly op: 'addBlock';
          readonly nodeId: string;
          readonly title: string;
          readonly type: ChangeBlockType;
          /** The agent's, block's or flow's name; null for a person or an agent still to make. */
          readonly itemName: string | null;
      }
    | { readonly op: 'removeBlock'; readonly title: string }
    | {
          readonly op: 'addWire' | 'changeWire';
          readonly edgeId: string;
          readonly from: string;
          readonly output: string;
          readonly to: string;
          readonly maxLoops: number | null;
          readonly returnMode: ReturnMode;
          /** The block the output went to before, when the wire replaced one. */
          readonly was: string | null;
      }
    | {
          readonly op: 'removeWire';
          readonly from: string;
          readonly output: string;
          readonly to: string;
      }
    | {
          readonly op: 'changeBlock';
          readonly nodeId: string;
          readonly title: string;
          /** Which settings changed: `title`, `agent`, `instructions`, `outputs`… */
          readonly fields: readonly string[];
      };

/** What a change needs to know of the library besides the rules' catalog. */
export interface PipelineChangeCatalog extends PipelineCatalog {
    /** Agents' names by id. */
    readonly agentNames: ReadonlyMap<string, string>;
    /**
     * Agents other steps create, by their `ref`: the name they will have, and what was made
     * once applied — a Landed agent's id, or the repository or machine agent file — which the
     * block then runs.
     */
    readonly refs?: ReadonlyMap<string, MadeAgent>;
    /**
     * Repository agents by `<repoKey>/<name>`, as the repositories' last scans listed them.
     * Unchecked when absent.
     */
    readonly repoAgents?: ReadonlySet<string>;
}

/** An agent another step of the change set makes: its name, and where it was made once applied. */
export interface MadeAgent {
    readonly name: string;
    readonly id: string | null;
    readonly repoAgent?: RepoAgentRef | null;
    readonly machineAgent?: MachineAgentRef | null;
}

/** The agent an operation names, from `agent` or the older `agentId` / `agentRef`. */
export function agentPickOf(op: {
    readonly agent?: AgentPick | undefined;
    readonly agentId?: string | undefined;
    readonly agentRef?: string | undefined;
}): AgentPick | null {
    if (op.agent !== undefined) return op.agent;
    if (op.agentId !== undefined) return { landedId: op.agentId };
    if (op.agentRef !== undefined) return { ref: op.agentRef };
    return null;
}

/** A made agent as the pick a block runs; null while it is not made. */
export function pickOfMade(made: MadeAgent): AgentPick | null {
    if (made.id !== null) return { landedId: made.id };
    if (made.repoAgent) return { repo: made.repoAgent };
    if (made.machineAgent) return { machine: made.machineAgent };
    return null;
}

/** The map with a change applied, what each operation did, and what did not fit. */
export interface PipelineChangeResult {
    readonly graph: PipelineGraph;
    readonly notes: readonly PipelineChangeNote[];
    /** Operations that did not fit the map, by index, with why (plain words, for Claude too). */
    readonly errors: readonly { readonly index: number; readonly message: string }[];
    /** New and changed blocks and wires, by id. */
    readonly marks: {
        readonly nodes: Readonly<Record<string, ChangeMark>>;
        readonly edges: Readonly<Record<string, ChangeMark>>;
    };
    /** Agent blocks that wait for an agent another step creates: block id → ref. */
    readonly pending: Readonly<Record<string, string>>;
}

/** How far apart the rows of a map are, as the starter maps lay them out. */
const ROW = 170;
/** The longest wire id (`PipelineEdgeId`). */
const MAX_EDGE_ID_LENGTH = 40;

/** A short, stable hash of `text` (FNV-1a, base 36). */
function hashOf(value: string): string {
    let hash = 0x811c9dc5;
    for (let at = 0; at < value.length; at += 1) {
        hash ^= value.charCodeAt(at);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(36);
}

/** A wire's id, as the editor makes it: one per output. */
export function pipelineEdgeIdOf(source: string, output: string): string {
    const id = `${source}--${output}`;
    if (id.length <= MAX_EDGE_ID_LENGTH) return id;
    const hash = hashOf(id);
    return `${id.slice(0, MAX_EDGE_ID_LENGTH - hash.length - 1)}-${hash}`;
}

/** A key for a label: lower case, `_` between words, starting with a letter. */
function keyOf(label: string): string {
    const slug = label
        .normalize('NFKD')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 36);
    return /^[a-z]/.test(slug) ? slug : `o_${slug}`.replace(/_+$/, '') || 'output';
}

/** An id made from a title: `ai-reviewer`, unique on the map. */
function nodeIdOf(title: string, taken: ReadonlySet<string>, wanted: string | undefined): string {
    const base =
        wanted !== undefined && wanted !== ''
            ? wanted
            : `ai-${title
                  .normalize('NFKD')
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/^-+|-+$/g, '')
                  .slice(0, 30)}`.replace(/-$/, '') || 'ai-block';
    if (!taken.has(base)) return base;
    for (let n = 2; ; n += 1) {
        const id = `${base.slice(0, 36)}-${n}`;
        if (!taken.has(id)) return id;
    }
}

const sameText = (a: string, b: string): boolean =>
    a.trim().toLowerCase() === b.trim().toLowerCase();

/** A block's name as a person reads it in a list of changes. */
function shownTitle(node: PipelineNode): string {
    if (node.kind === PipelineNodeKind.enum.start) return 'When';
    if (node.kind === PipelineNodeKind.enum.done) return 'Done';
    return nodeTitle(node) ?? node.id;
}

/** The outputs of a new agent or person block, from what Claude gave. */
function outputsOf(given: readonly ChangeOutput[]): PipelineOutput[] {
    const taken = new Set<string>();
    return given.map((output) => {
        let key = output.key ?? keyOf(output.label);
        for (let n = 2; taken.has(key); n += 1) key = `${keyOf(output.label)}_${n}`;
        taken.add(key);
        return {
            key,
            label: output.label,
            fields: output.fields.map((name) => ({ name, description: '' })),
        };
    });
}

/**
 * Applies a change to a map: each operation in order, against the map as the earlier ones left
 * it. An operation that does not fit (a block, an output, an agent or a library block that is
 * not there) is left out and said in `errors`; the others still apply. New blocks are placed
 * below the block whose wire leads to them, and the blocks after it move down one row. Wires
 * that go back get a "max" (the default when none is given); others lose theirs.
 */
export function applyPipelineChange(
    start: PipelineGraph,
    ops: readonly PipelineChangeOp[],
    catalog: PipelineChangeCatalog,
): PipelineChangeResult {
    let nodes: PipelineNode[] = start.nodes.map((node) => node);
    let edges: PipelineEdge[] = start.edges.map((edge) => edge);
    const notes: PipelineChangeNote[] = [];
    const errors: { index: number; message: string }[] = [];
    const nodeMarks = new Map<string, ChangeMark>();
    const edgeMarks = new Map<string, ChangeMark>();
    const pending = new Map<string, string>();
    const placed = new Set<string>();

    const listOfBlocks = () => nodes.map(shownTitle).join(', ');
    const find = (ref: string): PipelineNode | undefined => {
        const wanted = ref.trim();
        return (
            nodes.find(({ id }) => id === wanted) ??
            nodes.find((node) => sameText(shownTitle(node), wanted)) ??
            (sameText(wanted, 'start') || sameText(wanted, 'when · ticket created')
                ? nodes.find(({ kind }) => kind === PipelineNodeKind.enum.start)
                : undefined)
        );
    };
    const blockOrError = (ref: string, index: number): PipelineNode | null => {
        const node = find(ref);
        if (node === undefined) {
            errors.push({
                index,
                message: `There is no block "${ref}" on the pipeline. Its blocks: ${listOfBlocks()}.`,
            });
            return null;
        }
        return node;
    };
    const outputOf = (node: PipelineNode, wanted: string, index: number) => {
        const outputs = nodeOutputs(node, catalog);
        const output =
            outputs.find(({ key }) => key === wanted.trim()) ??
            outputs.find(({ label }) => sameText(label, wanted));
        if (output === undefined) {
            errors.push({
                index,
                message:
                    outputs.length === 0
                        ? `${shownTitle(node)} has no outputs.`
                        : `${shownTitle(node)} has no output "${wanted}". Its outputs: ${outputs
                              .map(({ key, label }) => `${label} (${key})`)
                              .join(', ')}.`,
            });
            return null;
        }
        return output;
    };
    const markNode = (id: string, mark: ChangeMark) => {
        if (nodeMarks.get(id) !== ChangeMark.New) nodeMarks.set(id, mark);
    };
    const markEdge = (id: string, mark: ChangeMark) => {
        if (edgeMarks.get(id) !== ChangeMark.New) edgeMarks.set(id, mark);
    };
    /** The agent an operation names; an error message when it does not fit. */
    const agentOf = (
        pick: AgentPick | null,
    ):
        | {
              id: string | null;
              repoAgent: RepoAgentRef | null;
              machineAgent: MachineAgentRef | null;
              name: string | null;
              ref: string | null;
          }
        | string => {
        const none = { id: null, repoAgent: null, machineAgent: null, name: null, ref: null };
        if (pick === null) return none;
        if ('landedId' in pick) {
            const name = catalog.agentNames.get(pick.landedId);
            return name === undefined
                ? `There is no Landed agent ${pick.landedId}. Use an id from list_agents (place "landed"), {"repo":{"repoKey","name"}} or {"machine":{"name"}} for an agent file of a repository or a machine, or {"ref"} of a createAgent proposal of this change set.`
                : { ...none, id: pick.landedId, name };
        }
        if ('repo' in pick) {
            const { repoKey, name } = pick.repo;
            if (catalog.repositoryKeys !== undefined && !catalog.repositoryKeys.has(repoKey)) {
                return `The workspace has no repository ${repoKey}. Its repositories: ${[...catalog.repositoryKeys].join(', ') || 'none'}.`;
            }
            if (catalog.repoAgents !== undefined && !catalog.repoAgents.has(`${repoKey}/${name}`)) {
                const listed = [...catalog.repoAgents]
                    .filter((one) => one.startsWith(`${repoKey}/`))
                    .map((one) => one.slice(repoKey.length + 1));
                return `${repoKey} has no agent ${name} (.claude/agents/${name}.md on its main branch, as last scanned). Its agents: ${listed.join(', ') || 'none'}.`;
            }
            return { ...none, repoAgent: pick.repo, name };
        }
        if ('machine' in pick) {
            const { name } = pick.machine;
            if (catalog.machineAgents !== undefined && !catalog.machineAgents.has(name)) {
                return `No worker reports the machine agent ${name} (~/.claude/agents/${name}.md). Machine agents: ${[...catalog.machineAgents.keys()].join(', ') || 'none (a worker lists its agents only when it shows personal items)'}.`;
            }
            return { ...none, machineAgent: pick.machine, name };
        }
        const made = catalog.refs?.get(pick.ref);
        if (made === undefined) {
            return `No createAgent proposal of this change set has the ref "${pick.ref}"; propose that agent first with this ref, or name an agent that exists (list_agents).`;
        }
        // What another step made is taken as it says (a scan may not list a new file yet).
        if (made.id !== null) return { ...none, id: made.id, name: made.name };
        if (made.repoAgent) return { ...none, repoAgent: made.repoAgent, name: made.name };
        if (made.machineAgent) return { ...none, machineAgent: made.machineAgent, name: made.name };
        return { ...none, name: made.name, ref: pick.ref };
    };
    const libraryBlockOf = (blockId: string, flow: boolean): string | { name: string } => {
        const block = catalog.blocks.get(blockId);
        if (block === undefined || (block.kind === 'subpipeline') !== flow) {
            return flow
                ? `There is no flow ${blockId}. Use an id from list_flows.`
                : `There is no library block ${blockId}. Use an id from list_blocks.`;
        }
        return { name: block.name };
    };

    ops.forEach((op, index) => {
        switch (op.op) {
            case 'addBlock': {
                const titleTaken = nodes.some((node) => sameText(shownTitle(node), op.title));
                if (titleTaken) {
                    errors.push({
                        index,
                        message: `A block titled "${op.title}" is already on the pipeline; give the new block another title.`,
                    });
                    return;
                }
                const id = nodeIdOf(op.title, new Set(nodes.map((node) => node.id)), op.id);
                const position = { x: 0, y: 0 };
                let node: PipelineNode;
                let itemName: string | null = null;
                if (op.type === 'agent') {
                    const agent = agentOf(agentPickOf(op));
                    if (typeof agent === 'string') {
                        errors.push({ index, message: agent });
                        return;
                    }
                    if (
                        agent.id === null &&
                        agent.repoAgent === null &&
                        agent.machineAgent === null &&
                        agent.ref === null
                    ) {
                        errors.push({
                            index,
                            message:
                                'An agent block needs agent: {"landedId"} | {"repo":{"repoKey","name"}} | {"machine":{"name"}} | {"ref"}.',
                        });
                        return;
                    }
                    itemName = agent.name;
                    if (agent.ref !== null) pending.set(id, agent.ref);
                    const agentNode: AgentNode = {
                        id,
                        kind: PipelineNodeKind.enum.agent,
                        position,
                        title: op.title,
                        agentId: agent.id,
                        repoAgent: agent.repoAgent,
                        machineAgent: agent.machineAgent,
                        instructions: op.instructions ?? '',
                        inputs: (op.inputs ?? []).filter((ref) => /^@[^@.\r\n]+\.[a-z]/.test(ref)),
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
                        outputs: outputsOf(op.outputs ?? [{ label: 'Done', fields: ['summary'] }]),
                    };
                    node = agentNode;
                } else if (op.type === 'person') {
                    const person: PersonNode = {
                        id,
                        kind: PipelineNodeKind.enum.person,
                        position,
                        title: op.title,
                        who: op.who ?? '',
                        question: op.instructions ?? '',
                        outputs:
                            op.outputs === undefined
                                ? [
                                      {
                                          key: PERSON_ANSWERED_KEY,
                                          label: 'Answered',
                                          fields: [{ name: 'answer', description: '' }],
                                      },
                                      { key: PERSON_CANCEL_KEY, label: 'Cancel', fields: [] },
                                  ]
                                : outputsOf(op.outputs),
                    };
                    node = person;
                } else {
                    if (op.blockId === undefined) {
                        errors.push({
                            index,
                            message: `A ${op.type === 'flow' ? 'flow' : 'library'} block needs blockId (from ${op.type === 'flow' ? 'list_flows' : 'list_blocks'}).`,
                        });
                        return;
                    }
                    const found = libraryBlockOf(op.blockId, op.type === 'flow');
                    if (typeof found === 'string') {
                        errors.push({ index, message: found });
                        return;
                    }
                    itemName = found.name;
                    const block = catalog.blocks.get(op.blockId);
                    const library: LibraryBlockNode = {
                        id,
                        kind: PipelineNodeKind.enum.block,
                        position,
                        title: op.title,
                        blockId: op.blockId,
                        inputs: (block?.inputs ?? []).map(({ name }) => ({ name, value: '' })),
                        repository: null,
                        repos: null,
                    };
                    node = library;
                }
                nodes = [...nodes, node];
                markNode(id, ChangeMark.New);
                notes.push({
                    op: 'addBlock',
                    nodeId: id,
                    title: op.title,
                    type: op.type,
                    itemName,
                });
                return;
            }
            case 'removeBlock': {
                const node = blockOrError(op.block, index);
                if (node === null) return;
                if (node.kind === PipelineNodeKind.enum.start) {
                    errors.push({ index, message: 'The entry point (When) cannot be removed.' });
                    return;
                }
                nodes = nodes.filter(({ id }) => id !== node.id);
                edges = edges.filter(
                    ({ source, target }) => source !== node.id && target !== node.id,
                );
                nodeMarks.delete(node.id);
                pending.delete(node.id);
                notes.push({ op: 'removeBlock', title: shownTitle(node) });
                return;
            }
            case 'addWire':
            case 'changeWire': {
                const from = blockOrError(op.from, index);
                if (from === null) return;
                const output = outputOf(from, op.output, index);
                if (output === null) return;
                const existing = edges.find(
                    (edge) => edge.source === from.id && edge.sourceOutput === output.key,
                );
                if (op.op === 'changeWire' && existing === undefined) {
                    errors.push({
                        index,
                        message: `${shownTitle(from)} · ${output.label} is not wired yet; use addWire.`,
                    });
                    return;
                }
                const targetRef = op.to;
                let target: PipelineNode | null = null;
                if (targetRef !== undefined) {
                    target = blockOrError(targetRef, index);
                    if (target === null) return;
                } else {
                    target = nodes.find(({ id }) => id === existing?.target) ?? null;
                }
                if (target === null) return;
                if (
                    target.kind === PipelineNodeKind.enum.start ||
                    target.kind === PipelineNodeKind.enum.input
                ) {
                    errors.push({ index, message: 'Nothing can be wired into the entry point.' });
                    return;
                }
                if (target.id === from.id) {
                    errors.push({ index, message: 'A block cannot be wired to itself.' });
                    return;
                }
                const id = pipelineEdgeIdOf(from.id, output.key);
                const was =
                    existing !== undefined && existing.target !== target.id
                        ? (nodes.find((node) => node.id === existing.target) ?? null)
                        : null;
                const edge: PipelineEdge = {
                    id,
                    source: from.id,
                    sourceOutput: output.key,
                    target: target.id,
                    maxLoops:
                        op.maxLoops !== undefined ? op.maxLoops : (existing?.maxLoops ?? null),
                    returnMode: op.returnMode ?? existing?.returnMode ?? 'fresh',
                };
                edges = [
                    ...edges.filter(
                        (one) => !(one.source === from.id && one.sourceOutput === output.key),
                    ),
                    edge,
                ];
                const isNew = existing === undefined;
                markEdge(id, isNew ? ChangeMark.New : ChangeMark.Changed);
                notes.push({
                    op: isNew ? 'addWire' : 'changeWire',
                    edgeId: id,
                    from: shownTitle(from),
                    output: output.label,
                    to: shownTitle(target),
                    maxLoops: edge.maxLoops,
                    returnMode: edge.returnMode,
                    was: was === null ? null : shownTitle(was),
                });
                return;
            }
            case 'removeWire': {
                const from = blockOrError(op.from, index);
                if (from === null) return;
                const output = outputOf(from, op.output, index);
                if (output === null) return;
                const existing = edges.find(
                    (edge) => edge.source === from.id && edge.sourceOutput === output.key,
                );
                if (existing === undefined) {
                    errors.push({
                        index,
                        message: `${shownTitle(from)} · ${output.label} is not wired.`,
                    });
                    return;
                }
                edges = edges.filter(({ id }) => id !== existing.id);
                edgeMarks.delete(existing.id);
                const target = nodes.find(({ id }) => id === existing.target);
                notes.push({
                    op: 'removeWire',
                    from: shownTitle(from),
                    output: output.label,
                    to: target === undefined ? existing.target : shownTitle(target),
                });
                return;
            }
            case 'changeBlock': {
                const node = blockOrError(op.block, index);
                if (node === null) return;
                const fields: string[] = [];
                let changed: PipelineNode = node;
                if (op.title !== undefined && !sameText(op.title, shownTitle(node))) {
                    if (
                        node.kind === PipelineNodeKind.enum.start ||
                        node.kind === PipelineNodeKind.enum.done ||
                        node.kind === PipelineNodeKind.enum.input ||
                        node.kind === PipelineNodeKind.enum.output
                    ) {
                        errors.push({
                            index,
                            message: `${shownTitle(node)} has no title to change.`,
                        });
                        return;
                    }
                    if (
                        nodes.some(
                            (one) =>
                                one.id !== node.id && sameText(shownTitle(one), op.title ?? ''),
                        )
                    ) {
                        errors.push({
                            index,
                            message: `A block titled "${op.title}" is already on the pipeline.`,
                        });
                        return;
                    }
                    changed = { ...changed, title: op.title } as PipelineNode;
                    fields.push('title');
                }
                const pick = agentPickOf(op);
                if (pick !== null) {
                    if (changed.kind !== PipelineNodeKind.enum.agent) {
                        errors.push({
                            index,
                            message: `${shownTitle(node)} is not an agent block.`,
                        });
                        return;
                    }
                    const agent = agentOf(pick);
                    if (typeof agent === 'string') {
                        errors.push({ index, message: agent });
                        return;
                    }
                    changed = {
                        ...changed,
                        agentId: agent.id,
                        repoAgent: agent.repoAgent,
                        machineAgent: agent.machineAgent,
                    };
                    if (agent.ref !== null) pending.set(node.id, agent.ref);
                    else pending.delete(node.id);
                    fields.push('agent');
                }
                if (op.blockId !== undefined) {
                    if (changed.kind !== PipelineNodeKind.enum.block) {
                        errors.push({
                            index,
                            message: `${shownTitle(node)} is not a library block.`,
                        });
                        return;
                    }
                    const current =
                        changed.blockId === null ? undefined : catalog.blocks.get(changed.blockId);
                    const flow = current === undefined ? true : current.kind === 'subpipeline';
                    const found = libraryBlockOf(op.blockId, flow);
                    if (typeof found === 'string') {
                        errors.push({ index, message: found });
                        return;
                    }
                    const block = catalog.blocks.get(op.blockId);
                    changed = {
                        ...changed,
                        blockId: op.blockId,
                        inputs: (block?.inputs ?? []).map(({ name }) => ({
                            name,
                            value:
                                changed.kind === PipelineNodeKind.enum.block
                                    ? (changed.inputs.find((input) => input.name === name)?.value ??
                                      '')
                                    : '',
                        })),
                    };
                    fields.push('block');
                }
                if (op.instructions !== undefined) {
                    if (changed.kind === PipelineNodeKind.enum.agent) {
                        changed = { ...changed, instructions: op.instructions };
                    } else if (changed.kind === PipelineNodeKind.enum.person) {
                        changed = { ...changed, question: op.instructions };
                    } else {
                        errors.push({ index, message: `${shownTitle(node)} has no instructions.` });
                        return;
                    }
                    fields.push('instructions');
                }
                if (op.who !== undefined) {
                    if (changed.kind !== PipelineNodeKind.enum.person) {
                        errors.push({
                            index,
                            message: `${shownTitle(node)} is not a person block.`,
                        });
                        return;
                    }
                    changed = { ...changed, who: op.who };
                    fields.push('who');
                }
                if (op.inputs !== undefined) {
                    if (changed.kind !== PipelineNodeKind.enum.agent) {
                        errors.push({
                            index,
                            message: `${shownTitle(node)} is not an agent block.`,
                        });
                        return;
                    }
                    changed = {
                        ...changed,
                        inputs: op.inputs.filter((ref) => /^@[^@.\r\n]+\.[a-z]/.test(ref)),
                    };
                    fields.push('inputs');
                }
                if (op.outputs !== undefined) {
                    if (
                        changed.kind !== PipelineNodeKind.enum.agent &&
                        changed.kind !== PipelineNodeKind.enum.person
                    ) {
                        errors.push({
                            index,
                            message: `Only agent and person blocks have outputs to change; ${shownTitle(node)} has its own.`,
                        });
                        return;
                    }
                    // An output whose label stays keeps its key, so its wire stays.
                    const before = changed.outputs;
                    const outputs = outputsOf(
                        op.outputs.map((output) => ({
                            ...output,
                            key:
                                output.key ??
                                before.find(({ label }) => sameText(label, output.label))?.key,
                        })),
                    );
                    changed = { ...changed, outputs };
                    const keys = new Set(outputs.map(({ key }) => key));
                    edges = edges.filter(
                        (edge) => edge.source !== node.id || keys.has(edge.sourceOutput),
                    );
                    fields.push('outputs');
                }
                if (fields.length === 0) return;
                nodes = nodes.map((one) => (one.id === node.id ? changed : one));
                markNode(node.id, ChangeMark.Changed);
                notes.push({
                    op: 'changeBlock',
                    nodeId: node.id,
                    title: shownTitle(changed),
                    fields,
                });
                return;
            }
        }
    });

    // New blocks: below the block that leads to them, the blocks after it one row further down.
    for (const [id, mark] of nodeMarks) {
        if (mark !== ChangeMark.New || placed.has(id)) continue;
        placed.add(id);
        const graphNow: PipelineGraph = { nodes, edges };
        const loops = loopEdgeIds(graphNow);
        const into = edges.find(
            (edge) =>
                edge.target === id &&
                !loops.has(edge.id) &&
                (nodeMarks.get(edge.source) !== ChangeMark.New || placed.has(edge.source)),
        );
        const source = nodes.find((node) => node.id === into?.source);
        if (source === undefined) {
            const lowest = nodes
                .filter(
                    (node) =>
                        node.id !== id &&
                        !(nodeMarks.get(node.id) === ChangeMark.New && !placed.has(node.id)),
                )
                .reduce((max, node) => Math.max(max, node.position.y), 0);
            nodes = nodes.map((node) =>
                node.id === id ? { ...node, position: { x: 0, y: lowest + ROW } } : node,
            );
            continue;
        }
        const y = source.position.y + ROW;
        const before = upstreamOf(graphNow, source.id);
        before.add(source.id);
        nodes = nodes.map((node) => {
            if (node.id === id) return { ...node, position: { x: source.position.x, y } };
            if (before.has(node.id) && node.position.y < y) return node;
            if (nodeMarks.get(node.id) === ChangeMark.New && !placed.has(node.id)) return node;
            return node.position.y >= y - ROW / 2
                ? { ...node, position: { x: node.position.x, y: node.position.y + ROW } }
                : node;
        });
    }

    // Wires that go back keep or get a "max"; the others have none.
    const graph: PipelineGraph = { nodes, edges };
    const loops = loopEdgeIds(graph);
    const withMaxes: PipelineGraph = {
        nodes,
        edges: edges.map((edge) => {
            const maxLoops = loops.has(edge.id) ? (edge.maxLoops ?? DEFAULT_PIPELINE_LOOPS) : null;
            return edge.maxLoops === maxLoops ? edge : { ...edge, maxLoops };
        }),
    };
    const finalNotes = notes.map((note) =>
        note.op === 'addWire' || note.op === 'changeWire'
            ? {
                  ...note,
                  maxLoops: withMaxes.edges.find(({ id }) => id === note.edgeId)?.maxLoops ?? null,
              }
            : note,
    );
    return {
        graph: withMaxes,
        notes: finalNotes,
        errors,
        marks: { nodes: Object.fromEntries(nodeMarks), edges: Object.fromEntries(edgeMarks) },
        pending: Object.fromEntries(pending),
    };
}

/** The refs of agents a change's blocks use before they exist, each once. */
export function agentRefsOfChange(ops: readonly PipelineChangeOp[]): string[] {
    const refs = ops.flatMap((op) => {
        if (op.op !== 'addBlock' && op.op !== 'changeBlock') return [];
        const pick = agentPickOf(op);
        return pick !== null && 'ref' in pick ? [pick.ref] : [];
    });
    return [...new Set(refs)];
}

/**
 * The change with each agent ref that was made swapped for what it made (`agent`): a Landed
 * agent's id, or a repository's or a machine's agent file.
 */
export function resolveAgentRefs(
    ops: readonly PipelineChangeOp[],
    picks: ReadonlyMap<string, AgentPick>,
): PipelineChangeOp[] {
    return ops.map((op) => {
        if (op.op !== 'addBlock' && op.op !== 'changeBlock') return op;
        const pick = agentPickOf(op);
        if (pick === null || !('ref' in pick)) return op;
        const made = picks.get(pick.ref);
        if (made === undefined) return op;
        const resolved = { ...op, agent: made };
        delete resolved.agentRef;
        delete resolved.agentId;
        return resolved;
    });
}

/** The change with each `agentRef` that has an id now replaced by that Landed agent. */
export function resolveChangeRefs(
    ops: readonly PipelineChangeOp[],
    ids: ReadonlyMap<string, string>,
): PipelineChangeOp[] {
    return resolveAgentRefs(
        ops,
        new Map([...ids].map(([ref, id]) => [ref, { landedId: id } as AgentPick])),
    );
}

/**
 * The ops with each `blockRef` swapped for the id of the block or flow it names (`idOf`); the
 * refs `idOf` does not know are said in `unknown`.
 */
export function resolveBlockRefs(
    ops: readonly PipelineChangeOp[],
    idOf: (ref: string) => string | null,
): { ops: PipelineChangeOp[]; unknown: string[] } {
    const unknown: string[] = [];
    const resolved = ops.map((op) => {
        if ((op.op !== 'addBlock' && op.op !== 'changeBlock') || op.blockRef === undefined) {
            return op;
        }
        const id = idOf(op.blockRef);
        if (id === null) {
            unknown.push(op.blockRef);
            return op;
        }
        const resolved: PipelineChangeOp = { ...op, blockId: id };
        delete (resolved as { blockRef?: string }).blockRef;
        return resolved;
    });
    return { ops: resolved, unknown };
}
