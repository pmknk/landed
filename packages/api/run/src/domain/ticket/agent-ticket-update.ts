import {
    MAX_AGENT_NOTE_SECTIONS,
    MAX_TICKET_DESCRIPTION_LENGTH,
    MAX_TICKET_LABELS,
    type AgentNoteSection,
    type TicketPriority,
    type UpdateTicketToolInput,
} from '@landed/contracts';

/** An agent's `update_ticket` that cannot be done; nothing changed. The agent reads why. */
export class AgentTicketUpdateRefused extends Error {}

/** Who changes the ticket: the agent, its version, the block and the run of it. */
export interface AgentTicketAuthor {
    readonly agentName: string;
    readonly agentVersion: number | null;
    readonly nodeId: string;
    readonly blockTitle: string;
    readonly runId: string | null;
}

/** What `update_ticket` may change on a ticket. */
export interface AgentEditableFields {
    readonly title: string;
    readonly description: string;
    readonly type: string | null;
    readonly labels: readonly string[];
    readonly priority: TicketPriority | null;
    readonly agentNotes: readonly AgentNoteSection[];
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const quoted = (text: string) => `“${text}”`;

/**
 * Applies an agent's `update_ticket` to the fields it may change: the section of the agent
 * notes with that title (case aside) is replaced, else added; markdown is appended to the
 * description under a divider naming the agent and block; labels are added (each once, case
 * aside) and removed; the type must be one of the project's (its spelling is the project's);
 * priority and title are set. Returns the new fields and each change in words; none when the
 * call changes nothing. Throws `AgentTicketUpdateRefused` when a limit or rule says no.
 */
export function applyAgentTicketUpdate(
    fields: AgentEditableFields,
    input: UpdateTicketToolInput,
    author: AgentTicketAuthor,
    projectTypes: readonly string[],
    now: Date,
): { fields: AgentEditableFields; changes: string[] } {
    const asked =
        input.section !== undefined ||
        input.appendToDescription !== undefined ||
        input.labels !== undefined ||
        input.type !== undefined ||
        input.priority !== undefined ||
        input.title !== undefined;
    if (!asked) {
        throw new AgentTicketUpdateRefused(
            'Give at least one of: section, appendToDescription, labels, type, priority, title.',
        );
    }
    const changes: string[] = [];
    let next: AgentEditableFields = fields;

    if (input.title !== undefined && input.title !== fields.title) {
        changes.push(`title ${quoted(fields.title)} → ${quoted(input.title)}`);
        next = { ...next, title: input.title };
    }

    if (input.type !== undefined) {
        let type: string | null = null;
        if (input.type !== null) {
            const found = projectTypes.find((one) => same(one, input.type ?? ''));
            if (found === undefined) {
                throw new AgentTicketUpdateRefused(
                    projectTypes.length === 0
                        ? 'This project has no ticket types; leave type out.'
                        : `"${input.type}" is not a ticket type of this project. Use one of: ${projectTypes.join(', ')} (or null to clear it).`,
                );
            }
            type = found;
        }
        if (type !== fields.type) {
            changes.push(type === null ? 'type cleared' : `type → ${type}`);
            next = { ...next, type };
        }
    }

    if (input.priority !== undefined && input.priority !== fields.priority) {
        changes.push(input.priority === null ? 'priority cleared' : `priority → ${input.priority}`);
        next = { ...next, priority: input.priority };
    }

    if (input.labels !== undefined) {
        const labels = [...fields.labels];
        const added: string[] = [];
        const removed: string[] = [];
        for (const label of input.labels.add) {
            if (labels.some((one) => same(one, label))) continue;
            labels.push(label);
            added.push(label);
        }
        for (const label of input.labels.remove) {
            const index = labels.findIndex((one) => same(one, label));
            if (index === -1) continue;
            removed.push(labels[index] ?? label);
            labels.splice(index, 1);
        }
        if (labels.length > MAX_TICKET_LABELS) {
            throw new AgentTicketUpdateRefused(
                `A ticket has at most ${MAX_TICKET_LABELS} labels; this would make ${labels.length}. Remove some.`,
            );
        }
        if (added.length > 0 || removed.length > 0) {
            changes.push(
                `labels ${[...added.map((one) => `+${one}`), ...removed.map((one) => `−${one}`)].join(', ')}`,
            );
            next = { ...next, labels };
        }
    }

    if (input.appendToDescription !== undefined) {
        const divider = `---\n\n_— from ${author.agentName} (${author.blockTitle})_\n\n`;
        const description = `${fields.description.trimEnd()}${fields.description.trim() === '' ? '' : '\n\n'}${divider}${input.appendToDescription}`;
        if (description.length > MAX_TICKET_DESCRIPTION_LENGTH) {
            throw new AgentTicketUpdateRefused(
                `The description may hold at most ${MAX_TICKET_DESCRIPTION_LENGTH} characters; this would make ${description.length}. Write a section instead.`,
            );
        }
        changes.push(`description +${input.appendToDescription.length} characters`);
        next = { ...next, description };
    }

    if (input.section !== undefined) {
        const { body } = input.section;
        const at = now.toISOString();
        const index = fields.agentNotes.findIndex((one) =>
            same(one.title, input.section?.title ?? ''),
        );
        // A section written again keeps its first spelling of the title.
        const title = fields.agentNotes[index]?.title ?? input.section.title;
        const written: AgentNoteSection = {
            title,
            body,
            agentName: author.agentName,
            agentVersion: author.agentVersion,
            nodeId: author.nodeId,
            blockTitle: author.blockTitle,
            runId: author.runId,
            createdAt: index === -1 ? at : (fields.agentNotes[index]?.createdAt ?? at),
            updatedAt: at,
        };
        if (index === -1 && fields.agentNotes.length >= MAX_AGENT_NOTE_SECTIONS) {
            throw new AgentTicketUpdateRefused(
                `The agent notes hold at most ${MAX_AGENT_NOTE_SECTIONS} sections: write into one that exists (same title) instead. They are: ${fields.agentNotes.map((one) => one.title).join(', ')}.`,
            );
        }
        const agentNotes =
            index === -1
                ? [...fields.agentNotes, written]
                : fields.agentNotes.map((one, i) => (i === index ? written : one));
        changes.push(`section ${quoted(title)}${index === -1 ? '' : ' replaced'}`);
        next = { ...next, agentNotes };
    }

    return { fields: next, changes };
}
