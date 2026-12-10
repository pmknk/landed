import { ASK_PERSON_TOOL, type AgentJobSpec, type WorkerJob } from '@landed/contracts';
import type { RepoWorktree } from '../workspace';

// The prompt of an agent job: the ticket, the repositories it works in, the task with its inputs, the notes the agent left
// on its last run, its milestones, the checks its answer must pass and the outputs to pick one
// of. A run that resumes a session gets a shorter prompt: why it is back, or which checks its
// answer failed.

/** An input's value as the prompt shows it: text as it is, anything else as JSON. */
function valueText(value: unknown): string {
    if (typeof value === 'string') return value;
    return `\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``;
}

/** Where the agent works: the repositories' worktrees it may use, and the one it starts in. */
export interface AgentWhere {
    readonly repos: readonly RepoWorktree[];
    readonly cwd: string;
}

/** The repositories the agent works in, one line each, as the prompt lists them. */
function repositoryLines(where: AgentWhere): string {
    return where.repos
        .map(({ repository, cwd, branch }) => {
            const name = repository.name.trim() === '' ? '' : ` (${repository.name.trim()})`;
            const start = cwd === where.cwd ? ' — your working directory' : '';
            return `- \`${repository.key}\`${name}: \`${cwd}\`, on the branch \`${branch}\` made from \`${repository.mainBranch}\`${repository.primary ? ', the primary repository' : ''}${start}`;
        })
        .join('\n');
}

export function agentPrompt(job: WorkerJob, spec: AgentJobSpec, where: AgentWhere): string {
    const parts: string[] = [];
    const several = where.repos.length > 1;
    const rule = `Never push, and never switch to or change another branch${several ? ' in any of them' : ''}.`;
    if (job.testRun !== null) {
        parts.push('# Test run');
        parts.push(
            job.project === null
                ? 'You work in a new, empty temporary folder. Never push.'
                : `You work in throwaway copies of the project's ${several ? 'repositories' : 'repository'}, deleted afterwards. ${rule}`,
        );
    } else {
        parts.push(`# Ticket ${job.ticket.key}: ${job.ticket.title}`);
        if (job.ticket.description.trim() !== '') parts.push(job.ticket.description.trim());
        parts.push(
            job.project === null
                ? 'You work in a temporary folder. Never push.'
                : `You work in the ticket's ${several ? 'repositories' : 'repository'}, each on the ticket's branch \`${job.branch}\`. ${rule}`,
        );
    }
    if (where.repos.length > 0) {
        parts.push(`## Repositories\n\n${repositoryLines(where)}`);
        if (several) {
            parts.push(
                'Each repository is its own git repository: commit in the one you changed, from its folder. Its path is also in `$LANDED_REPO_<KEY>` (the key in upper case, `-` as `_`).',
            );
        }
    }

    parts.push(`## Task: ${job.node.title}`, spec.task.trim() || '(No instructions.)');

    // An input with nothing in it yet (a person's comment before any review) is left out.
    const inputs = Object.entries(job.inputs).filter(([, value]) => value !== null && value !== '');
    if (inputs.length > 0) {
        parts.push('## Inputs');
        for (const [name, value] of inputs) parts.push(`### ${name}\n\n${valueText(value)}`);
    }

    if (spec.lastRunNotes !== null && spec.lastRunNotes.trim() !== '') {
        parts.push('## Your notes from your last run on this ticket', spec.lastRunNotes.trim());
    }

    if (spec.milestones.length > 0) {
        parts.push('## Milestones');
        parts.push(
            spec.milestones
                .map(({ toolName, milestone }) => {
                    const fields = milestone.fields.map(({ name }) => `\`${name}\``).join(', ');
                    return `- ${milestone.label}: call \`${toolName}\`${fields ? ` with ${fields}` : ''}${milestone.description ? `. ${milestone.description}` : ''}`;
                })
                .join('\n'),
        );
        parts.push(
            'Report each milestone as soon as it happens; the tool may answer with the result of a block Landed runs for it. Then go on: a milestone does not finish your work.',
        );
    }

    const checks = checkLines(spec);
    if (checks.length > 0) {
        parts.push('## Checked before you hand off', checks.join('\n'));
    }

    parts.push('## Outputs');
    const outputs = spec.outputs.map((output) => {
        const fields =
            output.fields.length === 0
                ? '  - (no fields)'
                : output.fields
                      .map(
                          (field) =>
                              `  - \`${field.name}\`${field.description ? `: ${field.description}` : ''}`,
                      )
                      .join('\n');
        return `- \`${output.key}\` (${output.label}), with its fields in \`data\`:\n${fields}`;
    });
    parts.push(outputs.join('\n'));
    parts.push(
        `Pick exactly one output. When you are done, answer with its key in \`output\`, its fields as text in \`data\`, and in \`notes\` what you would want to know if this task comes back to you on this ticket.`,
    );
    parts.push(
        `If you cannot go on without a person's decision, call \`${ASK_PERSON_TOOL}\` with your question and wait for the answer.`,
    );
    return `${parts.join('\n\n')}\n`;
}

/** The checks the answer must pass, one line each, as the agent reads them. */
function checkLines(spec: AgentJobSpec): string[] {
    const labelOf = (key: string) =>
        spec.outputs.find((output) => output.key === key)?.label ?? key;
    const milestoneOf = (key: string) =>
        spec.milestones.find(({ milestone }) => milestone.key === key)?.milestone.label ?? key;
    return spec.checks.map(({ check, block }) => {
        switch (check.kind) {
            case 'fields':
                return `- "${labelOf(check.output)}" has ${check.fields.map((field) => `\`${field}\``).join(', ')} not empty.`;
            case 'afterMilestone':
                return `- "${labelOf(check.output)}" only after you reported the milestone "${milestoneOf(check.milestone)}".`;
            case 'script':
                return `- ${block?.name ?? 'A script'} checks your answer${block?.description ? `: ${block.description}` : '.'}`;
        }
    });
}

/** The prompt of a run that goes on in the session of the block's last run on the ticket. */
export function resumePrompt(job: WorkerJob, spec: AgentJobSpec, where: AgentWhere): string {
    return [
        `The ticket ${job.ticket.key} came back to you at "${job.node.title}" (run ${job.attempt}). Go on in this session with what you know.`,
        agentPrompt(job, spec, where),
    ].join('\n\n');
}

/** The prompt that gives an answer that failed its checks back to the agent, to fix. */
export function checkRetryPrompt(failures: readonly string[], triesLeft: number): string {
    return [
        'Your answer did not pass the checks before it hands off:',
        failures.map((failure) => `- ${failure}`).join('\n'),
        `Fix what is wrong and answer again in the same format${triesLeft > 0 ? ` (${triesLeft} more ${triesLeft === 1 ? 'try' : 'tries'} after this one)` : ''}.`,
    ].join('\n\n');
}
