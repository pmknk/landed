import { ASK_PERSON_TOOL, type AgentJobSpec, type WorkerJob } from '@landed/contracts';

// The prompt of an agent job: the ticket, the task with its inputs, the notes the agent left
// on its last run, and the outputs to pick one of.

/** An input's value as the prompt shows it: text as it is, anything else as JSON. */
function valueText(value: unknown): string {
    if (typeof value === 'string') return value;
    return `\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``;
}

export function agentPrompt(job: WorkerJob, spec: AgentJobSpec): string {
    const parts: string[] = [];
    parts.push(`# Ticket ${job.ticket.key}: ${job.ticket.title}`);
    if (job.ticket.description.trim() !== '') parts.push(job.ticket.description.trim());
    parts.push(
        `You work in the folder of the ticket's branch \`${job.branch}\` (made from \`${job.project.mainBranch}\`). Never push, and never switch to or change another branch.`,
    );

    parts.push(`## Task: ${job.node.title}`, spec.task.trim() || '(No instructions.)');

    const inputs = Object.entries(job.inputs);
    if (inputs.length > 0) {
        parts.push('## Inputs');
        for (const [name, value] of inputs) parts.push(`### ${name}\n\n${valueText(value)}`);
    }

    if (spec.lastRunNotes !== null && spec.lastRunNotes.trim() !== '') {
        parts.push('## Your notes from your last run on this ticket', spec.lastRunNotes.trim());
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
