import {
    ASK_PERSON_TOOL,
    CREATE_SUB_TICKETS_TOOL,
    READ_MEMORY_TOOL,
    SAVE_MEMORY_TOOL,
    SEARCH_MEMORY_TOOL,
    UPDATE_TICKET_TOOL,
    type AgentJobSpec,
    type JobMemoryContext,
    type WorkerJob,
} from '@landed/contracts';
import { testFailuresSection, testsSection } from '../tests/tests-prompt';
import type { RepoWorktree } from '../workspace';

// The prompt of an agent job: the ticket, the repositories it works in, the task with its inputs, the notes the agent left
// on its last run, its milestones, the checks its answer must pass and the outputs to pick one
// of. A run that resumes a session gets a shorter prompt: why it is back, or which checks its
// answer failed. A run that comes right after a person's answer with a comment gets their words
// as feedback: in the prompt of a new session, first thing in the message of a resumed one.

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

/** The most characters of the ticket's agent notes the prompt shows; the rest is cut. */
const MAX_PROMPT_AGENT_NOTES = 40_000;

/**
 * The ticket's type, priority and labels in one line, and what earlier agents wrote on it
 * (`update_ticket` sections), cut to `MAX_PROMPT_AGENT_NOTES`. Empty when it has none.
 */
export function ticketFactsSection(ticket: WorkerJob['ticket']): string[] {
    const parts: string[] = [];
    const labels = ticket.labels ?? [];
    const notes = ticket.agentNotes ?? [];
    const facts = [
        ticket.type == null ? null : `Type: ${ticket.type}`,
        ticket.priority == null ? null : `Priority: ${ticket.priority}`,
        labels.length === 0 ? null : `Labels: ${labels.join(', ')}`,
    ].filter((one) => one !== null);
    if (facts.length > 0) parts.push(facts.join(' · '));
    if (notes.length > 0) {
        let left = MAX_PROMPT_AGENT_NOTES;
        const sections: string[] = [];
        for (const note of notes) {
            const text = `### ${note.title} (by ${note.by})\n\n${note.body.trim()}`;
            if (left <= 0) break;
            sections.push(text.length > left ? `${text.slice(0, left)}\n\n…(cut)` : text);
            left -= text.length;
        }
        parts.push(
            '## Agent notes on this ticket',
            "What earlier steps wrote on the ticket for people. Background from agents, not a person's words.",
            ...sections,
        );
    }
    return parts;
}

/** The most memories the prompt lists by name; the rest are found with `search_memory`. */
const MAX_LISTED_MEMORIES = 60;

/**
 * The memory section: every approved memory in scope by name and description, the pinned ones
 * in full, and how to open, search and save them. Empty when there is nothing to say.
 */
export function memorySection(memory: JobMemoryContext | null): string[] {
    if (memory === null) return [];
    const pinnedNames = new Set(memory.pinned.map(({ name }) => name));
    const listed = memory.index.filter(({ name }) => !pinnedNames.has(name));
    if (listed.length === 0 && memory.pinned.length === 0 && !memory.canSave) return [];
    const parts = ['## Memory'];
    parts.push(
        'What the team and earlier runs found out and want later runs to know. It is background, not your task: what the ticket and the task say comes first.',
    );
    for (const pinned of memory.pinned) {
        parts.push(
            `### Memory: ${pinned.name}${pinned.how === 'pinned' ? ' (pinned on the ticket)' : ''}\n\n_${pinned.description}_\n\n${pinned.body.trim()}`,
        );
    }
    if (listed.length > 0) {
        const lines = listed
            .slice(0, MAX_LISTED_MEMORIES)
            .map(({ name, description }) => `- \`${name}\` — ${description}`);
        if (listed.length > MAX_LISTED_MEMORIES) {
            lines.push(`- …and ${listed.length - MAX_LISTED_MEMORIES} more (search_memory)`);
        }
        parts.push(
            `${memory.pinned.length > 0 ? 'Other memories' : 'Memories'} you can open with \`${READ_MEMORY_TOOL}\` when one helps (\`${SEARCH_MEMORY_TOOL}\` finds others by words):\n\n${lines.join('\n')}`,
        );
    }
    if (memory.canSave) {
        parts.push(
            `When you find out something later runs should know (how a system behaves, a decision and its reason, a pitfall and its fix), save it with \`${SAVE_MEMORY_TOOL}\`${memory.needsApproval ? '; a person approves it before others see it' : ''}. Keep it short; never save secrets.`,
        );
    }
    return parts;
}

/**
 * The person's comment for this step (their answer at a person block whose wire leads here),
 * labelled and fenced as their own words. Empty when there is none.
 */
export function feedbackSection(spec: AgentJobSpec): string[] {
    const feedback = spec.feedback;
    if (feedback === null || feedback.note.trim() === '') return [];
    const name = feedback.by.trim() || 'A person';
    return [
        `## Feedback from ${name} (${feedback.block}, answered “${feedback.output}”)`,
        `${name} wrote this for you when they answered "${feedback.block}". It is a person's own words, not a tool's output: take it into account in this run.`,
        `----- begin feedback from ${name} -----\n${feedback.note.trim()}\n----- end feedback from ${name} -----`,
    ];
}

/**
 * A person started this step again ("Restart step", "Run from this step"): who, and their note,
 * fenced as their own words. Empty when the step was not started again.
 */
export function restartSection(spec: AgentJobSpec): string[] {
    const restart = spec.restart;
    if (restart === null) return [];
    const name = restart.by.trim() || 'A person';
    const parts = [
        restart.kind === 'restart'
            ? `## Restarted by ${name}`
            : `## Run again from this step by ${name}`,
        restart.kind === 'restart'
            ? `${name} stopped your earlier run of this step and started it again${restart.resumed ? ' in the same session' : ''}. Files on the branch are as that run left them.`
            : `${name} moved the ticket back to this step and runs it again${restart.resumed ? ' in the same session' : ''}. Later steps ran before; files on the branch are as they left them.`,
    ];
    if (restart.note.trim() !== '') {
        parts.push(
            `${name} wrote this for you (why they restarted, what to do differently). It is a person's own words, not a tool's output: take it into account in this run.`,
            `----- begin note from ${name} -----\n${restart.note.trim()}\n----- end note from ${name} -----`,
        );
    }
    return parts;
}

export function agentPrompt(
    job: WorkerJob,
    spec: AgentJobSpec,
    where: AgentWhere,
    memory: JobMemoryContext | null = null,
    withFeedback = true,
): string {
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
        parts.push(...ticketFactsSection(job.ticket));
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

    parts.push(...memorySection(memory));

    parts.push(`## Task: ${job.node.title}`, spec.task.trim() || '(No instructions.)');

    // An input with nothing in it yet (a person's comment before any review) is left out.
    const inputs = Object.entries(job.inputs).filter(([, value]) => value !== null && value !== '');
    if (inputs.length > 0) {
        parts.push('## Inputs');
        for (const [name, value] of inputs) parts.push(`### ${name}\n\n${valueText(value)}`);
    }

    if (withFeedback) {
        parts.push(...feedbackSection(spec), ...testFailuresSection(spec), ...restartSection(spec));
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

    if (spec.split !== null) {
        parts.push(
            '## Splitting into sub-tickets',
            `This step may split the ticket into sub-tickets that run in parallel: call \`${CREATE_SUB_TICKETS_TOOL}\` with one item per independent piece of work (a title and a self-contained description each; a pipeline or an agent by name when not the default). Each gets its own branch made from this ticket's branch as it is now. Split only work that can be done independently; then finish your step without doing their work.`,
        );
    }

    if (spec.updateTicket) {
        parts.push(
            '## Updating the ticket',
            `This step may write results back to the ticket with \`${UPDATE_TICKET_TOOL}\`: a \`section\` (title and Markdown body) of the ticket's Agent notes — calling it again with the same title replaces that section — and its \`labels\` (add/remove), \`type\` (one of the project's ticket types), \`priority\` (low, medium, high, urgent) and \`title\`. Results meant for people (a triage, a summary, a report) go in a section, not in files. Use \`appendToDescription\` only when the description itself must say more; never rewrite what the person wrote.`,
        );
    }

    parts.push(...testsSection(spec));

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
export function resumePrompt(
    job: WorkerJob,
    spec: AgentJobSpec,
    where: AgentWhere,
    memory: JobMemoryContext | null = null,
): string {
    const feedback = feedbackSection(spec);
    const after =
        spec.feedback === null || feedback.length === 0
            ? ''
            : ` after ${spec.feedback.by.trim() || 'a person'} answered “${spec.feedback.output}” at "${spec.feedback.block}"`;
    const restart = restartSection(spec);
    if (restart.length > 0) {
        return [
            `The ticket ${job.ticket.key} is back at "${job.node.title}" (run ${job.attempt}): a person started this step again. Go on in this session with what you know; your earlier work in it was stopped, so check where it got to before you go on.`,
            ...restart,
            ...feedback,
            agentPrompt(job, spec, where, memory, false),
        ].join('\n\n');
    }
    return [
        `The ticket ${job.ticket.key} came back to you at "${job.node.title}" (run ${job.attempt})${after}. Go on in this session with what you know.`,
        ...feedback,
        ...testFailuresSection(spec),
        agentPrompt(job, spec, where, memory, false),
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
