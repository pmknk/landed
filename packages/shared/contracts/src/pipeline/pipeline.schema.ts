import { z } from 'zod';
import {
    AgentCheck,
    AgentId,
    AgentRule,
    MAX_AGENT_RULE_LIST_LENGTH,
    Milestone,
} from '../library/agent.schema';
import { BlockId, BlockName } from '../library/block-base';
import { MAX_PROJECT_REPOSITORIES, ProjectId, RepositoryKey } from '../project/project.schema';

// Pipeline contracts shared by the web app and the API. Every project has one pipeline: a map
// of blocks. A ticket enters at the entry point (the Start block, "When · Ticket created") and moves along wires, from the
// output a block finished with to the block that comes next, until it reaches Done, or stops
// at an output that is not wired. For now it is configuration only: nothing runs it yet.
// Schemas set no messages: every refusal is identified by its zod issue code, path and params;
// the rules across blocks and wires are checked by `pipelineProblems` (pipeline-rules.ts).

/** How many blocks and wires a pipeline may have, each. */
export const MAX_PIPELINE_NODES = 100;
export const MAX_PIPELINE_EDGES = 300;
/** How many outputs, fields of one output, inputs or extra tools a block may have, each. */
export const MAX_PIPELINE_LIST_LENGTH = 30;
/** The longest block title, counted after trimming. */
export const MAX_PIPELINE_TITLE_LENGTH = 60;
/** The longest task instructions, question or block input value, in characters. */
export const MAX_PIPELINE_TEXT_LENGTH = 20_000;
/** The longest condition expression. */
export const MAX_PIPELINE_EXPRESSION_LENGTH = 500;
/** The most times a wire that goes back may be followed for one ticket. */
export const MAX_PIPELINE_LOOPS = 20;
/** The "max N" a wire that goes back gets when it is drawn. */
export const DEFAULT_PIPELINE_LOOPS = 2;
/** The farthest a block may be placed from the map's origin, either way. */
const MAX_COORDINATE = 100_000;

/** A block's id on the map, made by the web app: letters, digits, `_` and `-`. */
export const PipelineNodeId = z
    .string()
    .min(1)
    .max(40)
    .regex(/^[A-Za-z0-9_-]+$/);
export type PipelineNodeId = z.infer<typeof PipelineNodeId>;

/** How deep flows nest: the main map holds flows, and a flow may hold flows that hold none. */
export const MAX_FLOW_DEPTH = 2;

/**
 * The id of a block a ticket runs: a map block's id, or for a block of a flow on the map, the
 * flow block's id and the inner block's id, as `<outer>/<inner>`; a flow inside a flow adds one
 * more level (`feature/review/approve`).
 */
export const RunNodeId = z
    .string()
    .min(1)
    .max(122)
    .regex(/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+){0,2}$/);
export type RunNodeId = z.infer<typeof RunNodeId>;

/** A wire's id on the map, made by the web app. */
export const PipelineEdgeId = PipelineNodeId;
export type PipelineEdgeId = z.infer<typeof PipelineEdgeId>;

/**
 * What a block on the map is. `start` and `done` are fixed; `block` is a library block (a
 * sub-pipeline too). A sub-pipeline's own map starts at `input` and ends at an `output`
 * instead; those two are only on a sub-pipeline's map.
 */
export const PipelineNodeKind = z.enum([
    'start',
    'done',
    'agent',
    'person',
    'block',
    'condition',
    'input',
    'output',
]);
export type PipelineNodeKind = z.infer<typeof PipelineNodeKind>;

/**
 * A block's title, by which other blocks refer to its outputs (`@Write spec.spec`): one line,
 * without `@` or `.`, which would make a reference ambiguous.
 */
export const PipelineTitle = z
    .string()
    .trim()
    .min(1)
    .max(MAX_PIPELINE_TITLE_LENGTH)
    .regex(/^[^@.\r\n]+$/);
export type PipelineTitle = z.infer<typeof PipelineTitle>;

/** Where a block sits on the map, in map units. */
export const PipelinePosition = z.object({
    x: z.number().finite().min(-MAX_COORDINATE).max(MAX_COORDINATE),
    y: z.number().finite().min(-MAX_COORDINATE).max(MAX_COORDINATE),
});
export type PipelinePosition = z.infer<typeof PipelinePosition>;

/** One field of an output: the data the block hands on (`spec`), and what it holds. */
export const PipelineOutputField = z.object({
    name: BlockName,
    description: z.string().trim().max(300),
});
export type PipelineOutputField = z.infer<typeof PipelineOutputField>;

/**
 * One way an agent or a person block can finish ("Ready", "Needs fixes"): its key, the label
 * the map shows, and the fields it hands on.
 */
export const PipelineOutput = z.object({
    key: BlockName,
    label: z.string().trim().min(1).max(40),
    fields: z.array(PipelineOutputField).max(MAX_PIPELINE_LIST_LENGTH),
});
export type PipelineOutput = z.infer<typeof PipelineOutput>;

/** One input of a library block on the map: its name and the text passed, with `@refs`. */
export const PipelineBlockInput = z.object({
    name: BlockName,
    value: z.string().max(MAX_PIPELINE_TEXT_LENGTH),
});
export type PipelineBlockInput = z.infer<typeof PipelineBlockInput>;

/**
 * A reference to an upstream block's output field, or to a built-in one such as `changedRepos`:
 * `@<title>.<field>`.
 */
export const PipelineRef = z
    .string()
    .trim()
    .max(MAX_PIPELINE_TITLE_LENGTH + 45)
    .regex(/^@[^@.\r\n]+\.[a-z][A-Za-z0-9_]*$/);
export type PipelineRef = z.infer<typeof PipelineRef>;

const nodeShape = { id: PipelineNodeId, position: PipelinePosition };

/**
 * Where a script block runs, besides a repository's key: the ticket's folder on the worker,
 * the parent of every repository's worktree.
 */
export const TICKET_FOLDER = '@ticket';

/**
 * The repository a script block runs in: a repository's key, or `@ticket` for the ticket's
 * folder; null runs it in the primary repository.
 */
export const RunInRepository = z.union([RepositoryKey, z.literal(TICKET_FOLDER)]);
export type RunInRepository = z.infer<typeof RunInRepository>;

/** The repositories an agent block works in, by key; null for all of the project's. */
export const AgentRepositories = z
    .array(RepositoryKey)
    .min(1)
    .max(MAX_PROJECT_REPOSITORIES)
    .refine((keys) => new Set(keys).size === keys.length, {
        params: { reason: 'duplicateKey' },
    });
export type AgentRepositories = z.infer<typeof AgentRepositories>;
const outputs = z.array(PipelineOutput).min(1).max(MAX_PIPELINE_LIST_LENGTH);

/**
 * What starts a ticket on a pipeline, as its entry point ("When") says: for now only
 * `ticketCreated`, a ticket created (and started) in the project.
 */
export const StartTrigger = z.enum(['ticketCreated']);
export type StartTrigger = z.infer<typeof StartTrigger>;

/**
 * The entry point, "When · Ticket created": where every ticket enters; a pipeline has exactly
 * one. A map saved before it had a trigger reads as `ticketCreated`.
 */
export const StartNode = z.object({
    ...nodeShape,
    kind: z.literal(PipelineNodeKind.enum.start),
    trigger: StartTrigger.default(StartTrigger.enum.ticketCreated),
});
export type StartNode = z.infer<typeof StartNode>;

/** Where a ticket is finished; a pipeline may have several. */
export const DoneNode = z.object({ ...nodeShape, kind: z.literal(PipelineNodeKind.enum.done) });
export type DoneNode = z.infer<typeof DoneNode>;

/**
 * An agent of the library at work on the ticket: its task, the upstream data it reads, the
 * blocks it may call on top of the agent's own tools, and the outputs it picks one of when it
 * finishes. `agentId` is null until someone picks the agent.
 */
export const AgentNode = z.object({
    ...nodeShape,
    kind: z.literal(PipelineNodeKind.enum.agent),
    title: PipelineTitle,
    agentId: AgentId.nullable(),
    instructions: z.string().max(MAX_PIPELINE_TEXT_LENGTH),
    /** Upstream output fields it reads, as `@<title>.<field>`. */
    inputs: z.array(PipelineRef).max(MAX_PIPELINE_LIST_LENGTH),
    /** Whether it also reads its notes from its last run on the ticket (after a loop). */
    lastRunNotes: z.boolean(),
    /** Library blocks it may call as tools besides its agent's own, by id. */
    extraTools: z.array(BlockId).max(MAX_PIPELINE_LIST_LENGTH),
    outputs,
    /** Milestones it reports on top of its agent's own. */
    milestones: z.array(Milestone).max(MAX_AGENT_RULE_LIST_LENGTH).default([]),
    /** Rules on top of its agent's own; they may use the agent's milestones too. */
    rules: z.array(AgentRule).max(MAX_AGENT_RULE_LIST_LENGTH).default([]),
    /** Checks before it hands off, on top of its agent's own. */
    checks: z.array(AgentCheck).max(MAX_AGENT_RULE_LIST_LENGTH).default([]),
    /**
     * The repositories it works in, by key: it starts in the primary one (or the first chosen)
     * and may read and edit the others; null for all of the project's.
     */
    repositories: AgentRepositories.nullable().default(null),
});
export type AgentNode = z.infer<typeof AgentNode>;

/** A person answers a question or does a task; the ticket waits for them. */
export const PersonNode = z.object({
    ...nodeShape,
    kind: z.literal(PipelineNodeKind.enum.person),
    title: PipelineTitle,
    /** Who answers, as a role ("PM", "DB owner"). */
    who: z.string().trim().max(40),
    question: z.string().max(MAX_PIPELINE_TEXT_LENGTH),
    outputs,
});
export type PersonNode = z.infer<typeof PersonNode>;

/**
 * A block of the library: an HTTP, script or MCP block, or a flow. Its outputs are the library
 * block's, plus `failed`; the map only wires them. `blockId` is null on a flow block whose flow
 * is not picked yet ("Pick a flow"): it then has one output, `next`, where the flow's outputs go
 * once it is picked.
 */
export const LibraryBlockNode = z.object({
    ...nodeShape,
    kind: z.literal(PipelineNodeKind.enum.block),
    title: PipelineTitle,
    blockId: BlockId.nullable(),
    inputs: z.array(PipelineBlockInput).max(MAX_PIPELINE_LIST_LENGTH),
    /** Script blocks: the repository they run in; null for the primary one. */
    repository: RunInRepository.nullable().default(null),
});
export type LibraryBlockNode = z.infer<typeof LibraryBlockNode>;

/**
 * One branch of a condition with several outputs: its output's key and label, and the
 * expression that picks it (`@Ticket.type == "Bug"`).
 */
export const ConditionBranch = z.object({
    key: BlockName,
    label: z.string().trim().min(1).max(40),
    expression: z.string().trim().max(MAX_PIPELINE_EXPRESSION_LENGTH),
});
export type ConditionBranch = z.infer<typeof ConditionBranch>;

/**
 * Picks Yes or No by an expression over upstream data (`@Write code.files > 20`); or, with
 * `branches`, the first branch whose expression is true, and Other when none is.
 */
export const ConditionNode = z.object({
    ...nodeShape,
    kind: z.literal(PipelineNodeKind.enum.condition),
    title: PipelineTitle,
    expression: z.string().trim().max(MAX_PIPELINE_EXPRESSION_LENGTH),
    branches: z.array(ConditionBranch).max(MAX_PIPELINE_LIST_LENGTH).default([]),
});
export type ConditionNode = z.infer<typeof ConditionNode>;

/**
 * Where a sub-pipeline starts: its inputs, as the caller passed them, referred to as
 * `@Input.<name>`. A sub-pipeline's map has exactly one.
 */
export const InputNode = z.object({ ...nodeShape, kind: z.literal(PipelineNodeKind.enum.input) });
export type InputNode = z.infer<typeof InputNode>;

/** Where a sub-pipeline finishes, with one of its outputs (`output`, the output's key). */
export const OutputNode = z.object({
    ...nodeShape,
    kind: z.literal(PipelineNodeKind.enum.output),
    output: BlockName,
});
export type OutputNode = z.infer<typeof OutputNode>;

export const PipelineNode = z.discriminatedUnion('kind', [
    StartNode,
    DoneNode,
    AgentNode,
    PersonNode,
    LibraryBlockNode,
    ConditionNode,
    InputNode,
    OutputNode,
]);
export type PipelineNode = z.infer<typeof PipelineNode>;

/**
 * How a wire that goes back to an agent block runs it again: a new run with the inputs plus
 * the notes from its last run (`fresh`), or the same `claude` session resumed (`resume`), which
 * falls back to a new run with notes when the session cannot be resumed.
 */
export const ReturnMode = z.enum(['fresh', 'resume']);
export type ReturnMode = z.infer<typeof ReturnMode>;

/**
 * A wire: from one output of a block to the block that comes next. A wire that goes back to
 * an upstream block is a loop and needs `maxLoops`, the most times a ticket may follow it.
 */
export const PipelineEdge = z.object({
    id: PipelineEdgeId,
    source: PipelineNodeId,
    /** The key of the source's output. */
    sourceOutput: BlockName,
    target: PipelineNodeId,
    maxLoops: z.number().int().min(0).max(MAX_PIPELINE_LOOPS).nullable(),
    /** A wire that goes back to an agent block: how it runs the agent again. */
    returnMode: ReturnMode.default('fresh'),
});
export type PipelineEdge = z.infer<typeof PipelineEdge>;

/** The blocks and wires of a pipeline. Ids are unique; the other rules are problems. */
export const PipelineGraph = z
    .object({
        nodes: z.array(PipelineNode).max(MAX_PIPELINE_NODES),
        edges: z.array(PipelineEdge).max(MAX_PIPELINE_EDGES),
    })
    .superRefine((graph, ctx) => {
        const once = (ids: readonly string[], path: string, reason: string) => {
            const seen = new Set<string>();
            ids.forEach((id, index) => {
                if (seen.has(id)) {
                    ctx.addIssue({ code: 'custom', path: [path, index, 'id'], params: { reason } });
                }
                seen.add(id);
            });
        };
        once(
            graph.nodes.map(({ id }) => id),
            'nodes',
            'duplicateNode',
        );
        once(
            graph.edges.map(({ id }) => id),
            'edges',
            'duplicateEdge',
        );
    });
export type PipelineGraph = z.infer<typeof PipelineGraph>;

/**
 * `GET /api/workspaces/:workspaceId/projects/:projectId/pipeline`: the saved pipeline, or
 * `graph: null` and version 0 while nothing has been saved (the web app then offers a
 * default one).
 */
export const Pipeline = z.object({
    projectId: ProjectId,
    graph: PipelineGraph.nullable(),
    /** 0 while nothing is saved; then starts at 1 and goes up by one on every save. */
    version: z.number().int().min(0),
    updatedAt: z.iso.datetime().nullable(),
});
export type Pipeline = z.infer<typeof Pipeline>;

/**
 * `PUT /api/workspaces/:workspaceId/projects/:projectId/pipeline`: the whole map, and the
 * version the person edited (0 for the first save); a save on any other version is refused
 * with `409`, a map with problems with `422` `InvalidPipeline` and its `problems`.
 */
export const SavePipelineInput = z.object({
    graph: PipelineGraph,
    version: z.number().int().min(0),
});
export type SavePipelineInput = z.infer<typeof SavePipelineInput>;

/** What is wrong with a map; each code names the block, wire, output or reference. */
export const PipelineProblemCode = z.enum([
    /** No Start block. */
    'noStart',
    /** More than one Start block. */
    'manyStarts',
    /** A block no wire from Start reaches. */
    'unreachable',
    /** An agent block whose agent was not picked. */
    'agentMissing',
    /** An agent block whose agent the workspace does not have. */
    'unknownAgent',
    /** A library block, or an extra tool, the workspace does not have. */
    'unknownBlock',
    /** Two blocks with one title, so references to them are ambiguous. */
    'duplicateTitle',
    /** A reference to a block that does not exist. */
    'unknownRef',
    /** A reference to a block that does not come before this one. */
    'refNotUpstream',
    /** A reference to a field no output of that block has. */
    'unknownField',
    /** An output wired to more than one block. */
    'outputManyTargets',
    /** A wire from an output the block does not have. */
    'unknownOutput',
    /** A wire to or from a block that is not on the map. */
    'unknownNode',
    /** A wire that goes back without a "max" of at least 1. */
    'loopMax',
    /** Two milestones of an agent block with one key (its agent's included). */
    'duplicateMilestone',
    /** A rule or a check that names a milestone the agent block does not have. */
    'unknownMilestone',
    /** A rule input's `@milestone.<field>` that its milestone does not have. */
    'unknownMilestoneField',
    /** A rule input the rule's block does not have. */
    'unknownRuleInput',
    /** A check on an output the agent block does not have. */
    'unknownCheckOutput',
    /** A check on a field the output does not have. */
    'unknownCheckField',
    /** A custom check whose block is not a script block. */
    'checkNotScript',
    /** An Input or Output node on a project's pipeline, or Start or Done in a sub-pipeline. */
    'notAllowedHere',
    /** Kept for old answers: a sub-pipeline inside a sub-pipeline. */
    'nestedSubPipeline',
    /** A flow block whose flow was not picked. */
    'flowMissing',
    /** A flow that holds itself, directly or through another flow. */
    'flowCycle',
    /** Flows nested deeper than main map → flow → flow. */
    'flowTooDeep',
    /** A condition with two branches of one output, or a branch named Other. */
    'duplicateBranch',
    /** A sub-pipeline without its Input node. */
    'noInput',
    /** A sub-pipeline with more than one Input node. */
    'manyInputs',
    /** A sub-pipeline output that no Output node finishes with. */
    'outputNotReached',
    /** An Output node of an output the sub-pipeline does not have. */
    'unknownSubOutput',
    /** An agent, a person block or a flow in a flow agents call as a tool. */
    'notToolSafe',
    /** An agent or a script block that names a repository the project does not have. */
    'unknownRepository',
]);
export type PipelineProblemCode = z.infer<typeof PipelineProblemCode>;

/** One problem of a map, with the block, wire, output and reference it is about. */
export const PipelineProblem = z.object({
    code: PipelineProblemCode,
    nodeId: z.string().optional(),
    edgeId: z.string().optional(),
    output: z.string().optional(),
    ref: z.string().optional(),
});
export type PipelineProblem = z.infer<typeof PipelineProblem>;

/** The `422` body of a save whose map has problems. */
export const InvalidPipelineBody = z.object({
    code: z.literal('InvalidPipeline'),
    problems: z.array(PipelineProblem),
});
export type InvalidPipelineBody = z.infer<typeof InvalidPipelineBody>;

/** How a pipeline uses a library item: as a block on the map, or as an agent block's tool. */
export const PipelineUseKind = z.enum(['agent', 'block', 'tool']);
export type PipelineUseKind = z.infer<typeof PipelineUseKind>;

/** One block of one project's pipeline that uses an agent or a library block. */
export const PipelineUse = z.object({
    projectId: ProjectId,
    nodeId: PipelineNodeId,
    nodeTitle: z.string(),
    /** `agent`: the node runs this agent; `block`: it is this block; `tool`: it may call it. */
    kind: PipelineUseKind,
    /** The agent's or the block's id. */
    itemId: z.uuid(),
});
export type PipelineUse = z.infer<typeof PipelineUse>;

/**
 * `GET /api/workspaces/:workspaceId/pipeline-uses`: every use of the workspace's agents and
 * blocks in its projects' saved pipelines, by project then by node.
 */
export const PipelineUseList = z.object({ uses: z.array(PipelineUse) });
export type PipelineUseList = z.infer<typeof PipelineUseList>;

/**
 * The codes the pipeline endpoints answer with besides the shared ones and `ProjectNotFound`:
 * `InvalidPipeline` (422) with `problems` for a map that breaks the rules. A Member who asks
 * to save is refused with `NotAllowedForRole` (403), and a save on a stale version with
 * `Conflict` (409).
 */
export const PipelineErrorCode = z.enum(['InvalidPipeline']);
export type PipelineErrorCode = z.infer<typeof PipelineErrorCode>;
