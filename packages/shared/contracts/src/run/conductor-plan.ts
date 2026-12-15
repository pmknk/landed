import {
    DEFAULT_TEST_RUN_SETTINGS,
    newRunTestsNode,
    newWriteTestsNode,
} from '../testing/test-blocks';
import { TESTS_FAILED_OUTPUT, TESTS_PASSED_OUTPUT } from '../testing/test-tools';
import {
    PUSH_OUTPUT_NOTHING,
    PUSH_OUTPUT_PUSHED,
    START_OUTPUT_KEY,
    WAIT_OUTPUT_DONE,
    newPushNode,
    newWaitNode,
} from '../pipeline/pipeline-rules';
import {
    PipelineNodeKind,
    type AgentNode,
    type PipelineEdge,
    type PipelineGraph,
    type PipelineNode,
} from '../pipeline/pipeline.schema';
import type {
    ConductorChange,
    ConductorDraft,
    ConductorPlan,
    ConductorStep,
} from './conductor.schema';

// A Conductor plan as a pipeline map, and the diff of two plan versions. Pure: the API builds
// the ticket's pipeline copy with it, the web app the map view.

/** The map's row height: steps run top to bottom. */
const ROW = 170;

/** The id of a step's block on the map: the step's id. */
export const conductorNodeId = (step: string): string => step;

/** An agent step's outputs: its own, or one "Done". */
export function stepOutputs(step: ConductorStep): { key: string; label: string }[] {
    if (step.kind === 'runTests') {
        return [
            { key: TESTS_PASSED_OUTPUT, label: 'Passed' },
            { key: TESTS_FAILED_OUTPUT, label: 'Failed' },
        ];
    }
    if (step.kind === 'push') {
        return [
            { key: PUSH_OUTPUT_PUSHED, label: 'Pushed' },
            { key: PUSH_OUTPUT_NOTHING, label: 'Nothing to push' },
        ];
    }
    return step.outputs.length > 0 ? step.outputs : [{ key: 'done', label: 'Done' }];
}

/** The output that goes on to the next step: the first one (Passed, Pushed, Done). */
const mainOutput = (step: ConductorStep): string => stepOutputs(step)[0]?.key ?? 'done';

/** The instruction a step's agent gets: the (edited) instruction plus the steers' rules. */
export function stepInstruction(step: ConductorStep): string {
    const tests =
        step.tests === null || (step.tests.testIds.length === 0 && step.tests.environment === null)
            ? []
            : [
                  '',
                  `Tests: ${step.tests.testIds.length > 0 ? step.tests.testIds.join(', ') : 'the related ones'}${step.tests.environment === null ? '' : ` on ${step.tests.environment}`}.`,
              ];
    if (step.rules.length === 0) return [step.instruction, ...tests].join('\n');
    return [
        step.instruction,
        ...tests,
        '',
        'Rules from the person (steers; they only narrow what you may do):',
        ...step.rules.map((rule) => `- ${rule}`),
    ].join('\n');
}

/** The agent block of an agent step, before its kind's settings. */
function agentBlock(
    step: ConductorStep,
    index: number,
    drafts: readonly ConductorDraft[],
): AgentNode {
    const position = { x: 0, y: (index + 1) * ROW };
    const base =
        step.kind === 'writeTests'
            ? newWriteTestsNode(step.id, position, step.title)
            : step.kind === 'runTests'
              ? newRunTestsNode(step.id, position, step.title)
              : null;
    const ref = step.agent;
    let agentId: string | null = null;
    let repoAgent: AgentNode['repoAgent'] = null;
    let machineAgent: AgentNode['machineAgent'] = null;
    if (ref !== null && 'landedId' in ref) agentId = ref.landedId;
    if (ref !== null && 'repo' in ref) repoAgent = ref.repo;
    if (ref !== null && 'machine' in ref) machineAgent = ref.machine;
    if (ref !== null && 'draft' in ref) {
        agentId = drafts.find((draft) => draft.name === ref.draft)?.id ?? null;
    }
    const outputs = stepOutputs(step).map(({ key, label }) => ({
        key,
        label,
        fields: base?.outputs.find((output) => output.key === key)?.fields ?? [
            { name: 'summary', description: 'What you did, in a few lines.' },
        ],
    }));
    const node: AgentNode = {
        id: step.id,
        kind: PipelineNodeKind.enum.agent,
        position,
        title: step.title,
        agentId,
        repoAgent,
        machineAgent,
        instructions: stepInstruction(step),
        inputs: ['@Ticket.title', '@Ticket.description'],
        lastRunNotes: true,
        extraTools: [],
        outputs,
        milestones: [],
        rules: [],
        checks: [],
        repositories: step.repos !== null && step.repos.length > 0 ? step.repos : null,
        repos:
            step.repos !== null && step.repos.length > 0
                ? { source: 'specific', keys: step.repos, ref: '' }
                : { source: 'ticket', keys: [], ref: '' },
        memories: [...step.memoryIds],
        canSaveMemories: false,
        maySplit: step.split && step.kind === 'agent',
        mayUpdateTicket: false,
        tests:
            base?.tests === undefined
                ? { access: 'read', run: null, writes: false }
                : base.tests.run === null
                  ? base.tests
                  : {
                        ...base.tests,
                        run: {
                            ...DEFAULT_TEST_RUN_SETTINGS,
                            environment: step.tests?.environment ?? null,
                            selection:
                                (step.tests?.testIds.length ?? 0) > 0
                                    ? 'related'
                                    : DEFAULT_TEST_RUN_SETTINGS.selection,
                            tags: [],
                        },
                    },
    };
    return node;
}

/**
 * The map of a plan: When → the steps in order → Done. Each step's main output (Done, Passed,
 * Pushed) goes on to the next step; `next` sends an output elsewhere ("then one of"); a loop
 * goes back with its max. Other outputs (Run tests' Failed without a loop) are not wired: the
 * ticket stops there and the Planner is asked.
 */
export function planToGraph(plan: ConductorPlan, drafts: readonly ConductorDraft[]): PipelineGraph {
    const nodes: PipelineNode[] = [
        {
            id: 'start',
            kind: PipelineNodeKind.enum.start,
            position: { x: 0, y: 0 },
            trigger: 'ticketCreated',
        },
    ];
    const edges: PipelineEdge[] = [];
    const ids = new Set(plan.steps.map(({ id }) => id));
    const edge = (
        source: string,
        sourceOutput: string,
        target: string,
        maxLoops: number | null,
    ) => {
        edges.push({
            id: `${source}--${sourceOutput}`.slice(0, 40),
            source,
            sourceOutput,
            target,
            maxLoops,
            returnMode: 'fresh',
        });
    };
    plan.steps.forEach((step, index) => {
        if (step.kind === 'push') {
            nodes.push(newPushNode(step.id, { x: 0, y: (index + 1) * ROW }, step.title));
        } else if (step.kind === 'flow') {
            nodes.push({
                id: step.id,
                kind: PipelineNodeKind.enum.block,
                position: { x: 0, y: (index + 1) * ROW },
                title: step.title,
                blockId: step.flow?.blockId ?? null,
                inputs: [],
                repository: null,
                repos: null,
            });
        } else {
            nodes.push(agentBlock(step, index, drafts));
        }
    });
    nodes.push({
        id: 'done',
        kind: PipelineNodeKind.enum.done,
        position: { x: 35, y: (plan.steps.length + 1) * ROW },
    });
    const first = plan.steps[0];
    edge('start', START_OUTPUT_KEY, first === undefined ? 'done' : first.id, null);
    plan.steps.forEach((step, index) => {
        const following = plan.steps[index + 1]?.id ?? 'done';
        const wired = new Set<string>();
        for (const one of step.next) {
            if (!ids.has(one.step) || wired.has(one.output)) continue;
            const backwards = plan.steps.findIndex(({ id }) => id === one.step) <= index;
            edge(step.id, one.output, one.step, backwards ? 1 : null);
            wired.add(one.output);
        }
        if (step.loop !== null && ids.has(step.loop.back) && !wired.has(step.loop.output)) {
            edge(step.id, step.loop.output, step.loop.back, step.loop.max);
            wired.add(step.loop.output);
        }
        const main = mainOutput(step);
        if (!wired.has(main) && step.split && step.kind === 'agent') {
            // A splitting step waits for its sub-tickets (and merges them) before going on.
            const waitId = `${step.id}-subs`.slice(0, 40);
            nodes.push({
                ...newWaitNode(
                    waitId,
                    { x: 260, y: (index + 1) * ROW + 85 },
                    `Sub-tickets of ${step.title}`.slice(0, 60),
                ),
                mode: 'subTickets',
                subTicketsFrom: step.id,
            });
            edge(step.id, main, waitId, null);
            edge(waitId, WAIT_OUTPUT_DONE, following, null);
            wired.add(main);
        }
        if (!wired.has(main)) {
            edge(step.id, main, following, null);
            wired.add(main);
        }
        // Push & PR with nothing to push goes on too.
        if (step.kind === 'push' && !wired.has(PUSH_OUTPUT_NOTHING)) {
            edge(step.id, PUSH_OUTPUT_NOTHING, following, null);
        }
        // An agent step with several outputs and no wire for the others: they go on as well,
        // so only a failure (Run tests' Failed, a failed job) stops the ticket.
        if (step.kind === 'agent') {
            for (const { key } of stepOutputs(step)) {
                if (!wired.has(key)) edge(step.id, key, following, null);
            }
        }
    });
    return { nodes, edges };
}

/** What changed from one plan to the next, by step id. */
export function planChanges(before: ConductorPlan | null, after: ConductorPlan): ConductorChange[] {
    const changes: ConductorChange[] = [];
    const old = new Map((before?.steps ?? []).map((step) => [step.id, step]));
    for (const step of after.steps) {
        const was = old.get(step.id);
        if (was === undefined) {
            changes.push({ type: 'add', step: step.id, title: step.title, note: step.instruction });
            continue;
        }
        const notes: string[] = [];
        if (was.instruction !== step.instruction) notes.push('instruction');
        if (JSON.stringify(was.agent) !== JSON.stringify(step.agent)) notes.push('agent');
        if (JSON.stringify(was.tests) !== JSON.stringify(step.tests)) notes.push('tests');
        if (JSON.stringify(was.loop) !== JSON.stringify(step.loop)) notes.push('loop');
        if (was.title !== step.title) notes.push('title');
        const position = before?.steps.findIndex(({ id }) => id === step.id) ?? -1;
        const prior = after.steps.findIndex(({ id }) => id === step.id);
        const movedBefore = (before?.steps ?? [])
            .slice(0, position)
            .filter(({ id }) => after.steps.some((one) => one.id === id))
            .map(({ id }) => id);
        const nowBefore = after.steps
            .slice(0, prior)
            .filter(({ id }) => old.has(id))
            .map(({ id }) => id);
        if (movedBefore.join(',') !== nowBefore.join(',')) notes.push('order');
        if (notes.length > 0) {
            changes.push({
                type: 'change',
                step: step.id,
                title: step.title,
                note: notes.join(', '),
            });
        }
    }
    for (const step of before?.steps ?? []) {
        if (!after.steps.some(({ id }) => id === step.id)) {
            changes.push({ type: 'remove', step: step.id, title: step.title, note: '' });
        }
    }
    return changes;
}

/** A plan's estimate: minutes and US dollars, summed over its steps. */
export function planEstimate(plan: { readonly steps: readonly ConductorStep[] }): {
    minutes: number;
    usd: number;
} {
    return plan.steps.reduce(
        (sum, step) => ({
            minutes: sum.minutes + (step.estimateMinutes ?? 0),
            usd: sum.usd + (step.estimateUsd ?? 0),
        }),
        { minutes: 0, usd: 0 },
    );
}

/** Whether a plan runs a draft agent (Auto + confirm new agents waits for it). */
export const planUsesDrafts = (plan: ConductorPlan): boolean =>
    plan.steps.some((step) => step.agent !== null && 'draft' in step.agent);
