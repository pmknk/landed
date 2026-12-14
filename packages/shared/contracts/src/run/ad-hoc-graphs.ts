import { FAILED_OUTPUT_KEY } from '../library/block.schema';
import { START_OUTPUT_KEY, refTo } from '../pipeline/pipeline-rules';
import {
    PipelineNodeKind,
    type PipelineEdge,
    type PipelineGraph,
} from '../pipeline/pipeline.schema';
import {
    TASK_ACCEPT_KEY,
    TASK_AGENT_NODE_ID,
    TASK_AGENT_TITLE,
    TASK_COMMENT_FIELD,
    TASK_RESULT_FIELD,
    TASK_REVIEW_NODE_ID,
    TASK_REVIEW_TITLE,
    TASK_SEND_BACK_KEY,
} from './ticket.schema';

// The maps of tickets that no pipeline holds: a task from the Inbox, and the child run of a
// sub-pipeline an agent called as a tool.

/** How many times a task may be sent back. */
export const MAX_TASK_SEND_BACKS = 20;

/** The output an agent finishes a task with. */
export const TASK_DONE_OUTPUT_KEY = 'done';

const at = (x: number, y: number) => ({ x, y });

const wire = (
    source: string,
    sourceOutput: string,
    target: string,
    loop?: { maxLoops: number },
): PipelineEdge => ({
    id: `${source}-${sourceOutput}`,
    source,
    sourceOutput,
    target,
    maxLoops: loop?.maxLoops ?? null,
    returnMode: loop === undefined ? 'fresh' : 'resume',
});

/**
 * A task's map: Start, then the agent at work on the task, then Done. With `askBeforeFinish`,
 * its answer goes to a person first ("Your review"): Accept finishes it, Send back returns it
 * to the agent with a comment, in the same session.
 */
export function taskGraphOf(input: {
    agentId: string;
    task: string;
    askBeforeFinish: boolean;
}): PipelineGraph {
    const comment = refTo(TASK_REVIEW_TITLE, TASK_COMMENT_FIELD);
    const nodes: PipelineGraph['nodes'] = [
        {
            id: 'start',
            kind: PipelineNodeKind.enum.start,
            position: at(0, 0),
            trigger: 'ticketCreated',
        },
        {
            id: TASK_AGENT_NODE_ID,
            kind: PipelineNodeKind.enum.agent,
            position: at(280, 0),
            title: TASK_AGENT_TITLE,
            agentId: input.agentId,
            repoAgent: null,
            machineAgent: null,
            instructions: input.task,
            inputs: input.askBeforeFinish ? [comment] : [],
            lastRunNotes: false,
            extraTools: [],
            outputs: [
                {
                    key: TASK_DONE_OUTPUT_KEY,
                    label: 'Done',
                    fields: [
                        {
                            name: TASK_RESULT_FIELD,
                            description: 'Your answer: what you did or found, for the person.',
                        },
                    ],
                },
            ],
            milestones: [],
            rules: [],
            checks: [],
            repositories: null,
            repos: null,
            memories: [],
            canSaveMemories: false,
            maySplit: false,
            mayUpdateTicket: false,
        },
        { id: 'done', kind: PipelineNodeKind.enum.done, position: at(840, 0) },
    ];
    if (!input.askBeforeFinish) {
        return {
            nodes,
            edges: [
                wire('start', START_OUTPUT_KEY, TASK_AGENT_NODE_ID),
                wire(TASK_AGENT_NODE_ID, TASK_DONE_OUTPUT_KEY, 'done'),
            ],
        };
    }
    nodes.push({
        id: TASK_REVIEW_NODE_ID,
        kind: PipelineNodeKind.enum.person,
        position: at(560, 0),
        title: TASK_REVIEW_TITLE,
        who: '',
        question: refTo(TASK_AGENT_TITLE, TASK_RESULT_FIELD),
        outputs: [
            { key: TASK_ACCEPT_KEY, label: 'Accept', fields: [] },
            {
                key: TASK_SEND_BACK_KEY,
                label: 'Send back',
                fields: [{ name: TASK_COMMENT_FIELD, description: 'What to change.' }],
            },
        ],
    });
    return {
        nodes,
        edges: [
            wire('start', START_OUTPUT_KEY, TASK_AGENT_NODE_ID),
            wire(TASK_AGENT_NODE_ID, TASK_DONE_OUTPUT_KEY, TASK_REVIEW_NODE_ID),
            wire(TASK_REVIEW_NODE_ID, TASK_ACCEPT_KEY, 'done'),
            wire(TASK_REVIEW_NODE_ID, TASK_SEND_BACK_KEY, TASK_AGENT_NODE_ID, {
                maxLoops: MAX_TASK_SEND_BACKS,
            }),
        ],
    };
}

/** The id of the sub-pipeline's block on a child run's map. */
export const CHILD_RUN_NODE_ID = 'sub';

/**
 * A child run's map: Start, the sub-pipeline with the inputs the agent passed, and Done after
 * each of its outputs, Failed included.
 */
export function childRunGraphOf(input: {
    blockId: string;
    outputKeys: readonly string[];
    inputs: Readonly<Record<string, string>>;
}): PipelineGraph {
    return {
        nodes: [
            {
                id: 'start',
                kind: PipelineNodeKind.enum.start,
                position: at(0, 0),
                trigger: 'ticketCreated',
            },
            {
                id: CHILD_RUN_NODE_ID,
                kind: PipelineNodeKind.enum.block,
                position: at(280, 0),
                title: 'Sub-pipeline',
                blockId: input.blockId,
                inputs: Object.entries(input.inputs).map(([name, value]) => ({ name, value })),
                repository: null,
                repos: null,
            },
            { id: 'done', kind: PipelineNodeKind.enum.done, position: at(560, 0) },
        ],
        edges: [
            wire('start', START_OUTPUT_KEY, CHILD_RUN_NODE_ID),
            ...[...input.outputKeys, FAILED_OUTPUT_KEY].map((key) =>
                wire(CHILD_RUN_NODE_ID, key, 'done'),
            ),
        ],
    };
}
