import { PipelineNodeKind, type PipelineNode, type PipelineProblem } from '@landed/contracts';

/** The part of a block's settings in the inspector that a problem is about. */
export type InspectorField =
    | 'title'
    | 'agent'
    | 'instructions'
    | 'inputs'
    | 'outputs'
    | 'milestones'
    | 'checks'
    | 'repositories'
    | 'tools'
    | 'other';

/** One problem of the selected block, as the inspector shows it beside its field. */
export interface InspectorProblem {
    readonly field: InspectorField;
    /** For a problem with one output: its key, so that output's card is outlined. */
    readonly output?: string;
    readonly message: string;
}

/** A problem the schema found: the path into the graph it is at. */
export interface SchemaPath {
    readonly path?: readonly PropertyKey[];
}

const BY_CODE: Partial<Record<PipelineProblem['code'], InspectorField>> = {
    duplicateTitle: 'title',
    agentMissing: 'agent',
    unknownAgent: 'agent',
    unknownAgentRepository: 'agent',
    outputManyTargets: 'outputs',
    unknownOutput: 'outputs',
    loopMax: 'outputs',
    unknownSubOutput: 'outputs',
    duplicateBranch: 'outputs',
    reservedField: 'outputs',
    outputNotReached: 'outputs',
    duplicateMilestone: 'milestones',
    unknownMilestone: 'milestones',
    unknownMilestoneField: 'milestones',
    unknownRuleInput: 'milestones',
    unknownCheckOutput: 'checks',
    unknownCheckField: 'checks',
    checkNotScript: 'checks',
    unknownRepository: 'repositories',
    repositoryChoice: 'repositories',
    pushNoRepositories: 'repositories',
    unknownBlock: 'tools',
};

const BY_SETTING: Record<string, InspectorField> = {
    title: 'title',
    agentId: 'agent',
    repoAgent: 'agent',
    machineAgent: 'agent',
    instructions: 'instructions',
    inputs: 'inputs',
    outputs: 'outputs',
    branches: 'outputs',
    milestones: 'milestones',
    rules: 'milestones',
    checks: 'checks',
    repositories: 'repositories',
    repos: 'repositories',
    extraTools: 'tools',
};

/** Where in the inspector a problem of `node` goes: a field, and an output when it has one. */
export function fieldOfProblem(
    problem: {
        readonly code: string;
        readonly ref?: string;
        readonly output?: string;
    } & SchemaPath,
    node: PipelineNode,
): Pick<InspectorProblem, 'field' | 'output'> {
    if (problem.code === 'invalidSettings') {
        // A wire's setting (its id, its "max") belongs with the output it leaves.
        const [list, , setting, index] = problem.path ?? [];
        if (list === 'edges') return { field: 'outputs', ...outputOf(problem) };
        const field = typeof setting === 'string' ? (BY_SETTING[setting] ?? 'other') : 'other';
        const output =
            setting === 'outputs' && typeof index === 'number' && 'outputs' in node
                ? node.outputs[index]?.key
                : undefined;
        return { field, ...(output ? { output } : {}) };
    }
    if (
        problem.code === 'unknownRef' ||
        problem.code === 'refNotUpstream' ||
        problem.code === 'unknownField'
    ) {
        const inInstructions =
            node.kind === PipelineNodeKind.enum.agent &&
            problem.ref !== undefined &&
            node.instructions.includes(problem.ref);
        return { field: inInstructions ? 'instructions' : 'inputs' };
    }
    const field = BY_CODE[problem.code as PipelineProblem['code']] ?? 'other';
    return { field, ...(field === 'outputs' ? outputOf(problem) : {}) };
}

function outputOf(problem: { readonly output?: string }): { output?: string } {
    return problem.output ? { output: problem.output } : {};
}
