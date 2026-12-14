import { z } from 'zod';
import {
    AgentCheck,
    AgentId,
    AgentRule,
    MAX_AGENT_RULE_LIST_LENGTH,
    Milestone,
} from '../library/agent.schema';
import { BlockId, BlockName, SecretName } from '../library/block-base';
import { MAX_PINNED_MEMORIES, MemoryId } from '../library/memory.schema';
import { ProjectId } from '../project/project.schema';
import { AgentNodeTests } from '../testing/test-tools';
import { MAX_PROJECT_REPOSITORIES, RepositoryKey } from '../project/repository.schema';

// Pipeline contracts shared by the web app and the API. A project has one or more pipelines
// (one of them its default), each a map of blocks; pick rules say which one a new ticket gets.
// A ticket enters at the entry point (the Start block, "When · Ticket created") and moves along
// wires, from the output a block finished with to the block that comes next, until it reaches
// Done, or stops at an output that is not wired.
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
 * instead; those two are only on a sub-pipeline's map. `push` ("Push & open PR") and `wait`
 * ("Wait") are built in: they are not library blocks.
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
    'push',
    'wait',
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

/**
 * Where a block's repositories come from: the project's default repositories (`project`; a
 * script takes the primary one only), the keys picked on the block (`specific`), the ticket's
 * chosen repositories (`ticket`, `@Ticket.repos`), a list of keys an upstream block handed on
 * (`data`, `@Triage.repos`), or none (`none`: the block works in an empty scratch folder of the
 * ticket, `<ticket folder>/_work/`).
 */
export const RepoSource = z.enum(['project', 'specific', 'ticket', 'data', 'none']);
export type RepoSource = z.infer<typeof RepoSource>;

/** The longest `@ref` a block's repositories may come from. */
const MAX_REPO_REF_LENGTH = 200;

/** Which repositories an agent or a script block works in. */
export const NodeRepos = z.object({
    source: RepoSource,
    /** `specific`: the workspace repositories, by key; the first one is where it starts. */
    keys: z.array(RepositoryKey).max(MAX_PROJECT_REPOSITORIES).default([]),
    /** `data`: the reference to a list of repository keys (`@Triage.repos`). */
    ref: z.string().trim().max(MAX_REPO_REF_LENGTH).default(''),
});
export type NodeRepos = z.infer<typeof NodeRepos>;

/** What a block that names no source works in: the project's default repositories. */
export const PROJECT_REPOS: NodeRepos = { source: 'project', keys: [], ref: '' };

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
/**
 * A repository's own agent, `<repo>/.claude/agents/<name>.md`: the repository by key and the
 * file's name without `.md` (the same rule as the library's `AgentFileName`).
 */
export const RepoAgentRef = z.object({
    repoKey: RepositoryKey,
    name: z
        .string()
        .min(1)
        .max(100)
        .regex(/^[A-Za-z0-9._-]+$/)
        .refine((name) => !name.startsWith('.')),
});
export type RepoAgentRef = z.infer<typeof RepoAgentRef>;

/**
 * An agent file of a worker's machine, `~/.claude/agents/<name>.md` (`$CLAUDE_CONFIG_DIR` when
 * set): the file's name without `.md`. The worker that runs the step reads it when it runs.
 */
export const MachineAgentRef = z.object({ name: RepoAgentRef.shape.name });
export type MachineAgentRef = z.infer<typeof MachineAgentRef>;

export const AgentNode = z.object({
    ...nodeShape,
    kind: z.literal(PipelineNodeKind.enum.agent),
    title: PipelineTitle,
    /** The Landed agent it runs; null while none is picked or when it runs a file agent. */
    agentId: AgentId.nullable(),
    /**
     * A repository agent it runs instead of a Landed agent, read from the ticket's branch when
     * the step runs; null (blocks saved before) for a Landed agent.
     */
    repoAgent: RepoAgentRef.nullable().default(null),
    /**
     * A machine's agent file it runs instead, read from the worker's `~/.claude/agents` when the
     * step runs; null for a Landed or a repository agent.
     */
    machineAgent: MachineAgentRef.nullable().default(null),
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
    /**
     * Where its repositories come from; null on a block saved before this choice, which then
     * reads `repositories` (null: the project's defaults, else those keys).
     */
    repos: NodeRepos.nullable().default(null),
    /** Memories it is given in full every time it runs ("Always reads"), by id. */
    memories: z.array(MemoryId).max(MAX_PINNED_MEMORIES).default([]),
    /** "Can save memories": its agent gets `save_memory`. */
    canSaveMemories: z.boolean().default(false),
    /**
     * "May split into sub-tickets": its agent gets `create_sub_tickets`, which makes sub-tickets
     * of the ticket that run in parallel; a Wait block on sub-tickets after it waits for them.
     */
    maySplit: z.boolean().default(false),
    /**
     * "May update the ticket": its agent gets `update_ticket`, which writes sections of the
     * ticket's agent notes and sets its labels, type, priority and title.
     */
    mayUpdateTicket: z.boolean().default(false),
    /**
     * Its tests permission (contracts `testing/test-tools.ts`): none, read, run or write; a
     * "Run tests" block also says what it runs, a "Write tests" block that it writes tests.
     * Absent on blocks saved before: none.
     */
    tests: AgentNodeTests.optional(),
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
    /**
     * Script blocks: where their repositories come from; null on a block saved before this
     * choice: the project's primary repository, or `repository` when it names one.
     */
    repos: NodeRepos.nullable().default(null),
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

/** Which repositories a Push & PR block pushes: those with changes, all, or the picked ones. */
export const PushRepositories = z.enum(['changed', 'all', 'picked']);
export type PushRepositories = z.infer<typeof PushRepositories>;

/** A git remote's name (`origin`). */
export const GitRemoteName = z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
export type GitRemoteName = z.infer<typeof GitRemoteName>;

/** The remote a Push & PR block pushes to when it is added. */
export const DEFAULT_PUSH_REMOTE = 'origin';
/** The worker secret a GitHub call reads when `gh` is not there or not signed in. */
export const DEFAULT_GITHUB_TOKEN_SECRET = 'GITHUB_TOKEN';
/** A pull request's title and body when a Push & PR block is added, with `@refs`. */
export const DEFAULT_PR_TITLE = '@Ticket.key: @Ticket.title';
export const DEFAULT_PR_BODY = '@Ticket.description\n\n---\nMade by Landed for @Ticket.key.';
/** The longest pull request title template. */
export const MAX_PR_TITLE_LENGTH = 300;

/**
 * "Push & open PR", built in: on the worker, for each repository it pushes, it commits what is
 * not committed yet ("<KEY>-<n>: <title>"), pushes only the ticket's branch
 * (`git push <remote> landed/<KEY>-<n>:landed/<KEY>-<n>`, never forced), then opens or updates
 * the pull request into the repository's main branch: with `gh` when it is installed and
 * signed in, otherwise with GitHub's REST API and the worker secret `tokenSecret`. Nothing else
 * in Landed pushes.
 */
export const PushNode = z.object({
    ...nodeShape,
    kind: z.literal(PipelineNodeKind.enum.push),
    title: PipelineTitle,
    repositories: PushRepositories.default('changed'),
    /** `picked`: the repositories it pushes, by key. */
    repositoryKeys: z.array(RepositoryKey).max(MAX_PROJECT_REPOSITORIES).default([]),
    remote: GitRemoteName.default(DEFAULT_PUSH_REMOTE),
    openPr: z.boolean().default(true),
    draft: z.boolean().default(true),
    /** The pull request's title and body, with `@refs`. */
    prTitle: z.string().max(MAX_PR_TITLE_LENGTH).default(DEFAULT_PR_TITLE),
    prBody: z.string().max(MAX_PIPELINE_TEXT_LENGTH).default(DEFAULT_PR_BODY),
    /** The worker secret with a GitHub token, read when `gh` cannot be used. */
    tokenSecret: SecretName.default(DEFAULT_GITHUB_TOKEN_SECRET),
});
export type PushNode = z.infer<typeof PushNode>;

/**
 * What a Wait block waits for: the GitHub Actions runs on the commits a Push & PR block pushed
 * (`ci`), a call to its webhook (`webhook`), some time (`timer`), or the sub-tickets an agent
 * of the ticket made (`subTickets`), whose branches it then merges into the ticket's.
 */
export const WaitMode = z.enum(['ci', 'webhook', 'timer', 'subTickets']);
export type WaitMode = z.infer<typeof WaitMode>;

/** How often a CI wait polls, at least and when it is added, in seconds. */
export const MIN_WAIT_POLL_SECONDS = 10;
export const DEFAULT_WAIT_POLL_SECONDS = 30;
/** How long a CI or webhook wait waits before it times out, when it is added, in seconds. */
export const DEFAULT_WAIT_TIMEOUT_SECONDS = 60 * 60;
/** The shortest wait, and the longest. */
export const MIN_WAIT_SECONDS = 10;
export const MAX_WAIT_SECONDS = 7 * 24 * 60 * 60;
/** How long a timer waits when it is added, in seconds. */
export const DEFAULT_WAIT_TIMER_SECONDS = 10 * 60;

/**
 * A Wait block's webhook token: the random part of its URL (`/api/hooks/wait/<token>`), made by
 * the API with the secret its calls are signed with.
 */
export const WaitHookToken = z
    .string()
    .min(20)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/);
export type WaitHookToken = z.infer<typeof WaitHookToken>;

/** One output of a webhook wait: its key and label, and the condition on the payload that picks it. */
export const WaitHookBranch = z.object({
    key: BlockName,
    label: z.string().trim().min(1).max(40),
    /** `$.conclusion == "success"`: a JSONPath, then `==` or `!=` and a JSON value. */
    expression: z.string().trim().max(MAX_PIPELINE_EXPRESSION_LENGTH),
});
export type WaitHookBranch = z.infer<typeof WaitHookBranch>;

/** One field a webhook wait hands on, read from the payload by a JSONPath. */
export const WaitHookField = z.object({
    name: BlockName,
    path: z.string().trim().min(1).max(200),
});
export type WaitHookField = z.infer<typeof WaitHookField>;

/**
 * "Wait", built in: the ticket waits with no process running. `ci` polls the GitHub Actions
 * runs of the commits the ticket pushed, with a short poll job every `pollSeconds`, scheduled by
 * Landed; `webhook` waits for a signed call to its URL that names the ticket; `timer` waits
 * `timerSeconds`. CI and webhook waits time out after `timeoutSeconds`.
 */
export const WaitNode = z.object({
    ...nodeShape,
    kind: z.literal(PipelineNodeKind.enum.wait),
    title: PipelineTitle,
    mode: WaitMode.default('ci'),
    /** CI: the workflows to wait for, by name; empty for every run on the commit. */
    workflows: z.array(z.string().trim().min(1).max(100)).max(MAX_PIPELINE_LIST_LENGTH).default([]),
    pollSeconds: z
        .number()
        .int()
        .min(MIN_WAIT_POLL_SECONDS)
        .max(3600)
        .default(DEFAULT_WAIT_POLL_SECONDS),
    timeoutSeconds: z
        .number()
        .int()
        .min(MIN_WAIT_SECONDS)
        .max(MAX_WAIT_SECONDS)
        .default(DEFAULT_WAIT_TIMEOUT_SECONDS),
    /** CI: the worker secret with a GitHub token, read when `gh` cannot be used. */
    tokenSecret: SecretName.default(DEFAULT_GITHUB_TOKEN_SECRET),
    /** Webhook: its URL's token; null until the API made one. */
    hookToken: WaitHookToken.nullable().default(null),
    /** Webhook: where the payload names the ticket, its branch or its key. */
    matchPath: z.string().trim().min(1).max(200).default('$.branch'),
    /** Webhook: its outputs, the first whose condition holds; Failed when none does. */
    branches: z
        .array(WaitHookBranch)
        .max(MAX_PIPELINE_LIST_LENGTH)
        .default([{ key: 'passed', label: 'Passed', expression: '$.conclusion == "success"' }]),
    /** Webhook: the fields it hands on, read from the payload. */
    fields: z.array(WaitHookField).max(MAX_PIPELINE_LIST_LENGTH).default([]),
    /** Timer: how long it waits. */
    timerSeconds: z
        .number()
        .int()
        .min(MIN_WAIT_SECONDS)
        .max(MAX_WAIT_SECONDS)
        .default(DEFAULT_WAIT_TIMER_SECONDS),
    /**
     * Sub-tickets: the agent block whose sub-tickets it waits for, by id; null for every
     * sub-ticket of the ticket.
     */
    subTicketsFrom: RunNodeId.nullable().default(null),
});
export type WaitNode = z.infer<typeof WaitNode>;

export const PipelineNode = z.discriminatedUnion('kind', [
    StartNode,
    DoneNode,
    AgentNode,
    PersonNode,
    LibraryBlockNode,
    ConditionNode,
    InputNode,
    OutputNode,
    PushNode,
    WaitNode,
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
    /**
     * Where the wire's middle was dragged to: an offset from where the map would draw it. Only
     * the drawing; absent or null draws the wire its usual way.
     */
    bend: PipelinePosition.nullable().optional(),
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

/** The id of one of a project's pipelines. The default pipeline of a project made before
 * projects had several pipelines has the project's id. */
export const PipelineId = z.uuid();
export type PipelineId = z.infer<typeof PipelineId>;

/** The longest pipeline name and description, counted after trimming. */
export const MAX_PIPELINE_NAME_LENGTH = 40;
export const MAX_PIPELINE_DESCRIPTION_LENGTH = 200;
/** How many pipelines a project may have. */
export const MAX_PROJECT_PIPELINES = 20;
/** The name of a project's first pipeline. */
export const DEFAULT_PIPELINE_NAME = 'Feature';

export const PipelineName = z
    .string()
    .trim()
    .min(1)
    .max(MAX_PIPELINE_NAME_LENGTH)
    .regex(/^[^\r\n]+$/);
export type PipelineName = z.infer<typeof PipelineName>;

/** The colours a pipeline's icon may be drawn in. */
export const PipelineColor = z.enum(['gray', 'blue', 'green', 'amber', 'red', 'violet']);
export type PipelineColor = z.infer<typeof PipelineColor>;

/**
 * `GET /api/workspaces/:workspaceId/projects/:projectId/pipelines/:pipelineId` (and the project's
 * default one at `…/pipeline`): one of the project's pipelines, with `graph: null` and version 0
 * while its map has not been saved (the web app then offers an empty one).
 */
export const Pipeline = z.object({
    id: PipelineId,
    projectId: ProjectId,
    name: z.string(),
    description: z.string().default(''),
    color: PipelineColor.default('blue'),
    /** The pipeline a new ticket gets when no pick rule matches; each project has one. */
    isDefault: z.boolean().default(true),
    graph: PipelineGraph.nullable(),
    /** 0 while nothing is saved; then starts at 1 and goes up by one on every save. */
    version: z.number().int().min(0),
    createdAt: z.iso.datetime().nullable().default(null),
    updatedAt: z.iso.datetime().nullable(),
});
export type Pipeline = z.infer<typeof Pipeline>;

/**
 * `PUT …/pipelines/:pipelineId/graph` (and `PUT …/pipeline` for the default one): the whole
 * map, and the version the person edited (0 for the first save); a save on any other version
 * is refused with `409`, a map with problems with `422` `InvalidPipeline` and its `problems`.
 */
export const SavePipelineInput = z.object({
    graph: PipelineGraph,
    version: z.number().int().min(0),
});
export type SavePipelineInput = z.infer<typeof SavePipelineInput>;

/** `POST …/projects/:projectId/pipelines`: a new pipeline, empty or a copy of another one. */
export const CreatePipelineInput = z.object({
    name: PipelineName,
    description: z.string().trim().max(MAX_PIPELINE_DESCRIPTION_LENGTH).default(''),
    color: PipelineColor.default('blue'),
    /** The pipeline whose map it starts with; null for an empty map (only When). */
    copyOf: PipelineId.nullable().default(null),
});
export type CreatePipelineInput = z.infer<typeof CreatePipelineInput>;

/** `PATCH …/pipelines/:pipelineId`: its name, description and colour. */
export const UpdatePipelineInput = z.object({
    name: PipelineName,
    description: z.string().trim().max(MAX_PIPELINE_DESCRIPTION_LENGTH).default(''),
    color: PipelineColor,
});
export type UpdatePipelineInput = z.infer<typeof UpdatePipelineInput>;

/** The longest value a pick rule compares with. */
export const MAX_PICK_RULE_VALUE_LENGTH = 60;
/** How many pick rules a project may have. */
export const MAX_PICK_RULES = 20;

/** What a pick rule looks at on a new ticket. */
export const PickConditionKind = z.enum(['type', 'label', 'onlyRepo', 'includesRepo']);
export type PickConditionKind = z.infer<typeof PickConditionKind>;

/**
 * When a pick rule matches a new ticket: its type is `value`, it has the label `value`, its only
 * repository is `value`, or its repositories include `value` (repository keys). Compared
 * without regard to case.
 */
export const PickCondition = z.object({
    kind: PickConditionKind,
    value: z.string().trim().min(1).max(MAX_PICK_RULE_VALUE_LENGTH),
});
export type PickCondition = z.infer<typeof PickCondition>;

/** One row of "Which pipeline a new ticket gets": when the condition matches, this pipeline. */
export const PipelinePickRule = z.object({ condition: PickCondition, pipelineId: PipelineId });
export type PipelinePickRule = z.infer<typeof PipelinePickRule>;

/**
 * `PUT …/projects/:projectId/pipeline-rules`: the project's pick rules in order, and the version
 * the person edited (`409` otherwise). A rule naming a pipeline the project does not have is
 * refused with `422` `PipelineNotFound`.
 */
export const SavePickRulesInput = z.object({
    rules: z.array(PipelinePickRule).max(MAX_PICK_RULES),
    version: z.number().int().min(0),
});
export type SavePickRulesInput = z.infer<typeof SavePickRulesInput>;

/**
 * `GET /api/workspaces/:workspaceId/projects/:projectId/pipelines`: the project's pipelines, the
 * default first then by name, and its pick rules in order (`rulesVersion` 0 while none were saved).
 */
export const PipelineList = z.object({
    pipelines: z.array(Pipeline),
    rules: z.array(PipelinePickRule),
    rulesVersion: z.number().int().min(0),
});
export type PipelineList = z.infer<typeof PipelineList>;

/** What a pick rule reads of a new ticket. */
export interface PickTicket {
    readonly type: string | null;
    readonly labels: readonly string[];
    readonly repos: readonly string[];
}

/** Which pipeline a new ticket gets, and the rule that picked it (null: the project's default). */
export interface PickedPipeline {
    readonly pipelineId: string | null;
    readonly rule: PipelinePickRule | null;
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** Whether a pick rule's condition matches the ticket. */
export function pickConditionMatches(condition: PickCondition, ticket: PickTicket): boolean {
    switch (condition.kind) {
        case 'type':
            return ticket.type !== null && same(ticket.type, condition.value);
        case 'label':
            return ticket.labels.some((label) => same(label, condition.value));
        case 'onlyRepo':
            return ticket.repos.length === 1 && same(ticket.repos[0] ?? '', condition.value);
        case 'includesRepo':
            return ticket.repos.some((repo) => same(repo, condition.value));
    }
}

/**
 * The pipeline a new ticket gets: the first rule (in order) that matches it and names a
 * pipeline the project has, else the project's default; `pipelineId` is null only for a
 * project without pipelines.
 */
export function pickPipeline(
    list: {
        readonly pipelines: readonly { readonly id: string; readonly isDefault: boolean }[];
        readonly rules: readonly PipelinePickRule[];
    },
    ticket: PickTicket,
): PickedPipeline {
    const ids = new Set(list.pipelines.map(({ id }) => id));
    const rule = list.rules.find(
        (one) => ids.has(one.pipelineId) && pickConditionMatches(one.condition, ticket),
    );
    if (rule !== undefined) return { pipelineId: rule.pipelineId, rule };
    const fallback = list.pipelines.find(({ isDefault }) => isDefault) ?? list.pipelines[0];
    return { pipelineId: fallback?.id ?? null, rule: null };
}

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
    /** A repository agent from a repository the pipeline cannot use. */
    'unknownAgentRepository',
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
    /** A person block's output field named like one the block hands on itself (`note`). */
    'reservedField',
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
    /** A block that names a repository the workspace does not have. */
    'unknownRepository',
    /** A block set to specific repositories without any, or to data without a reference. */
    'repositoryChoice',
    /** A CI wait with no Push & PR block before it. */
    'waitNeedsPush',
    /** A webhook wait without its URL yet, or a webhook condition that does not read. */
    'waitHook',
    /** A Push & PR block set to picked repositories without any. */
    'pushNoRepositories',
    /** A Wait on sub-tickets from a block that is not an agent block that may split. */
    'waitSubTickets',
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
    /** The pipeline of the project the block is on. */
    pipelineId: PipelineId.nullable().default(null),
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
export const PipelineErrorCode = z.enum([
    'InvalidPipeline',
    /** A pipeline the project does not have (404), or a rule that names one (422). */
    'PipelineNotFound',
    /** Deleting the project's default pipeline (409): make another one the default first. */
    'PipelineIsDefault',
    /** Deleting a pipeline a ticket is running (409). */
    'PipelineInUse',
    /** A project that has as many pipelines as it may (422). */
    'TooManyPipelines',
]);
export type PipelineErrorCode = z.infer<typeof PipelineErrorCode>;

/**
 * `POST /api/workspaces/:workspaceId/projects/:projectId/pipeline/wait-hooks` (a new one, for a
 * Wait block set to webhook, or to replace its URL) and `GET …/wait-hooks/:token` (to show its
 * secret again): a webhook's token and the secret its calls are signed with. Owners and Admins
 * only.
 */
export const WaitHook = z.object({ token: WaitHookToken, secret: z.string().min(1) });
export type WaitHook = z.infer<typeof WaitHook>;

/** Where a webhook wait is called: `<Landed's address>/api/hooks/wait/<token>`. */
export const WAIT_HOOK_PATH = '/api/hooks/wait/';
/** The header a webhook call is signed in: `sha256=<hex HMAC-SHA256 of the body>`. */
export const WAIT_HOOK_SIGNATURE_HEADER = 'X-Landed-Signature';

/** The answer to a webhook call: how many waiting tickets it matched and moved on. */
export const WaitHookAnswer = z.object({ matched: z.number().int().min(0) });
export type WaitHookAnswer = z.infer<typeof WaitHookAnswer>;

/**
 * The codes a webhook call is refused with: `WaitHookNotFound` (404) for a token no Wait block
 * has, `InvalidSignature` (401) for a body whose signature does not match its secret, and
 * `InvalidPayload` (400) for a body that is not JSON.
 */
export const WaitHookErrorCode = z.enum(['WaitHookNotFound', 'InvalidSignature', 'InvalidPayload']);
export type WaitHookErrorCode = z.infer<typeof WaitHookErrorCode>;
