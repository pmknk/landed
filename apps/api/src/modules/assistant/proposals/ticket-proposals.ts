import {
    CreateTicketInput,
    isTicketFinished,
    type ChatSuggestion,
    type TicketDetail,
    type UpdateTicketToolInput,
} from '@landed/contracts';
import { StartMode, TicketAction, type TicketEditableFields } from '@landed/run';
import type { ProposalDeps } from './proposal-deps';
import {
    COSTS_MONEY,
    meta,
    preview,
    ProposalRefused,
    row,
    rows,
    type Applied,
    type Inspection,
    type Person,
    type ProposalContext,
    type ProposalHandler,
    type ProposalOf,
    type UndoRecord,
} from './proposal-kit';

// Ticket proposals: create (a draft, or started), start, stop, restart a step or run from one,
// answer an Inbox question or act on a stuck ticket, set labels / priority / type / title,
// write an Agent notes section, pin agent versions. Every member may do these on the tickets
// they see, as on the ticket page; the use cases check it. Starting, stopping and re-running
// cost money (or stop work) and ask for a second confirm; they cannot be undone.

export const TICKET_KINDS = [
    'createTicket',
    'startTicket',
    'stopTicket',
    'rerunStep',
    'answerInbox',
    'actOnInbox',
    'updateTicket',
    'agentNote',
    'pinAgents',
] as const;

const NOT_UNDOABLE_RUN =
    'A run that started (or a step that ran) cannot be undone; stop it instead.';

export class TicketProposals implements ProposalHandler {
    constructor(private readonly deps: ProposalDeps) {}

    /** A ticket by id, as the person sees it (project and number for the use cases). */
    private async ticket(person: Person, ticketId: string): Promise<TicketDetail> {
        const found = await this.deps.tickets.get(person.workspaceId, ticketId);
        if (found === null) {
            throw new ProposalRefused(
                `There is no ticket ${ticketId}; use the ticket's id (not its key) from list_tickets or get_ticket.`,
            );
        }
        return this.deps.getTicket.execute({
            userId: person.userId,
            workspaceId: person.workspaceId,
            projectId: found.projectId,
            number: String(found.number),
        });
    }

    private where(person: Person, ticket: { projectId: string; number: number }) {
        return {
            userId: person.userId,
            workspaceId: person.workspaceId,
            projectId: ticket.projectId,
            number: String(ticket.number),
        };
    }

    async inspect(ctx: ProposalContext, proposal: ChatSuggestion): Promise<Inspection> {
        switch (proposal.kind) {
            case 'createTicket': {
                const project = await this.deps.projects.get(
                    ctx.userId,
                    ctx.workspaceId,
                    proposal.projectId,
                );
                if (
                    proposal.type !== null &&
                    !project.ticketTypes.some(
                        (one) => one.toLowerCase() === proposal.type?.toLowerCase(),
                    )
                ) {
                    throw new ProposalRefused(
                        `${project.key} has no ticket type ${proposal.type}. Its types: ${project.ticketTypes.join(', ') || 'none'}.`,
                    );
                }
                const draft = !proposal.start;
                return {
                    title: `${project.key} · ${proposal.ticketTitle}`,
                    projectId: project.id,
                    meta: meta({
                        confirm: draft ? null : `This starts the ticket at once. ${COSTS_MONEY}`,
                        safe: draft,
                        preview: preview({
                            fields: rows(
                                row('Title', null, proposal.ticketTitle),
                                row('Type', null, proposal.type),
                                row(
                                    'Labels',
                                    null,
                                    proposal.labels.length === 0 ? null : proposal.labels,
                                ),
                                row('Priority', null, proposal.priority),
                                row('Repositories', null, proposal.repos),
                                row(
                                    'Sub-ticket of',
                                    null,
                                    proposal.parentNumber === null
                                        ? null
                                        : `${project.key}-${proposal.parentNumber}`,
                                ),
                                row('Pin agent versions', null, proposal.pinAgents ? 'yes' : null),
                            ),
                            code:
                                proposal.description === ''
                                    ? null
                                    : {
                                          language: 'markdown',
                                          text: proposal.description,
                                          before: null,
                                      },
                            notes: [
                                draft
                                    ? 'Saved as a draft: nothing runs until it is started.'
                                    : 'Starts at once.',
                            ],
                        }),
                        undoable: draft,
                        undoNote: draft ? 'Undo deletes the draft.' : NOT_UNDOABLE_RUN,
                    }),
                };
            }
            case 'startTicket':
            case 'stopTicket': {
                const ticket = await this.ticket(ctx, proposal.ticketId);
                const start = proposal.kind === 'startTicket';
                if (start && ticket.status !== 'draft' && !isTicketFinished(ticket.status)) {
                    throw new ProposalRefused(
                        `${ticket.key} is ${ticket.status}: it is already running.`,
                    );
                }
                if (!start && isTicketFinished(ticket.status)) {
                    throw new ProposalRefused(`${ticket.key} is already ${ticket.status}.`);
                }
                return {
                    title: `${ticket.key} · ${ticket.title}`,
                    projectId: ticket.projectId,
                    number: ticket.number,
                    meta: meta({
                        confirm: start
                            ? `This ${ticket.status === 'draft' ? 'starts' : 'starts again'} ${ticket.key}. ${COSTS_MONEY}`
                            : `This stops ${ticket.key}: its running step is cancelled.`,
                        preview: preview({
                            fields: rows(
                                row('Status', ticket.status, start ? 'running' : 'stopped'),
                            ),
                        }),
                        undoable: false,
                        undoNote: start
                            ? NOT_UNDOABLE_RUN
                            : 'A stopped ticket can be started again.',
                    }),
                };
            }
            case 'rerunStep': {
                const ticket = await this.ticket(ctx, proposal.ticketId);
                const node =
                    proposal.nodeId === null
                        ? null
                        : ticket.nodes.find(({ id }) => id === proposal.nodeId);
                if (proposal.nodeId !== null && node === undefined) {
                    throw new ProposalRefused(
                        `${ticket.key} has no block ${proposal.nodeId}. Its blocks: ${ticket.nodes.map(({ id, title }) => `${title} (${id})`).join(', ')}.`,
                    );
                }
                const step = node?.title ?? ticket.currentNodeTitle ?? 'the current step';
                return {
                    title: `${ticket.key} · ${proposal.nodeId === null ? 'Restart' : 'Run from'} ${step}`,
                    projectId: ticket.projectId,
                    number: ticket.number,
                    meta: meta({
                        confirm: `This ${proposal.nodeId === null ? 'restarts' : 'runs again from'} ${step} on ${ticket.key}. ${COSTS_MONEY}`,
                        preview: preview({
                            fields: rows(
                                row('Step', null, step),
                                row(
                                    'Agent session',
                                    null,
                                    proposal.mode === 'resume' ? 'resume' : 'fresh',
                                ),
                                row(
                                    'Note for the agent',
                                    null,
                                    proposal.note === '' ? null : proposal.note,
                                ),
                            ),
                        }),
                        undoable: false,
                        undoNote: NOT_UNDOABLE_RUN,
                    }),
                };
            }
            case 'answerInbox':
            case 'actOnInbox': {
                const item = await this.deps.getInboxItem.execute({
                    userId: ctx.userId,
                    workspaceId: ctx.workspaceId,
                    itemId: proposal.itemId,
                });
                if (item.state !== 'open') throw new ProposalRefused('That Inbox item is closed.');
                const what =
                    proposal.kind === 'answerInbox'
                        ? `Answers ${item.ticketKey}'s question${proposal.answer.output === null ? '' : ` with ${item.outputs.find(({ key }) => key === proposal.answer.output)?.label ?? proposal.answer.output}`}`
                        : actWords(proposal.act, item.ticketKey);
                const stopping = proposal.kind === 'actOnInbox' && proposal.act.action === 'stop';
                return {
                    title: `${item.ticketKey} · ${item.nodeTitle ?? 'Inbox'}`,
                    projectId: item.projectId,
                    number: item.ticketNumber,
                    meta: meta({
                        confirm: stopping
                            ? `This stops ${item.ticketKey}.`
                            : `${what}: the ticket goes on. ${COSTS_MONEY}`,
                        preview: preview({
                            fields: rows(
                                row('Question', null, item.question),
                                proposal.kind === 'answerInbox'
                                    ? row(
                                          'Answer',
                                          null,
                                          proposal.answer.text || proposal.answer.output,
                                      )
                                    : row('Action', null, proposal.act.action),
                            ),
                            notes: [what],
                        }),
                        undoable: false,
                        undoNote: 'An answer or an action on a stuck ticket cannot be undone.',
                    }),
                };
            }
            case 'updateTicket': {
                const ticket = await this.ticket(ctx, proposal.ticketId);
                const labels = proposal.labels;
                const only = proposal.newTitle === undefined && proposal.type === undefined;
                return {
                    title: `${ticket.key} · ${ticket.title}`,
                    projectId: ticket.projectId,
                    number: ticket.number,
                    meta: meta({
                        safe: only,
                        preview: preview({
                            fields: rows(
                                proposal.newTitle === undefined
                                    ? null
                                    : row('Title', ticket.title, proposal.newTitle),
                                proposal.type === undefined
                                    ? null
                                    : row('Type', ticket.type, proposal.type),
                                proposal.priority === undefined
                                    ? null
                                    : row('Priority', ticket.priority, proposal.priority),
                                labels === undefined
                                    ? null
                                    : row(
                                          'Labels',
                                          ticket.labels,
                                          nextLabels(ticket.labels, labels),
                                      ),
                            ),
                        }),
                    }),
                };
            }
            case 'agentNote': {
                const ticket = await this.ticket(ctx, proposal.ticketId);
                const existing = ticket.agentNotes.find(
                    ({ title }) => title.toLowerCase() === proposal.section.toLowerCase(),
                );
                return {
                    title: `${ticket.key} · Agent notes: ${proposal.section}`,
                    projectId: ticket.projectId,
                    number: ticket.number,
                    meta: meta({
                        safe: true,
                        preview: preview({
                            code: {
                                language: 'markdown',
                                text: proposal.body,
                                before: existing?.body ?? null,
                            },
                            notes: [
                                existing === undefined
                                    ? 'Adds the section.'
                                    : 'Replaces the section.',
                            ],
                        }),
                    }),
                };
            }
            case 'pinAgents': {
                const ticket = await this.ticket(ctx, proposal.ticketId);
                return {
                    title: `${ticket.key} · ${ticket.title}`,
                    projectId: ticket.projectId,
                    number: ticket.number,
                    meta: meta({
                        preview: preview({
                            fields: rows(
                                row(
                                    'Pin agent versions',
                                    ticket.pinAgents ? 'on' : 'off',
                                    proposal.pinAgents ? 'on' : 'off',
                                ),
                            ),
                        }),
                    }),
                };
            }
            default:
                throw new ProposalRefused(`${proposal.kind} is not a ticket proposal.`);
        }
    }

    async apply(ctx: ProposalContext, proposal: ChatSuggestion): Promise<Applied> {
        switch (proposal.kind) {
            case 'createTicket':
                return this.create(ctx, proposal);
            case 'startTicket': {
                const ticket = await this.ticket(ctx, proposal.ticketId);
                const detail = await this.deps.startTicket.execute({
                    ...this.where(ctx, ticket),
                    mode: ticket.status === 'draft' ? StartMode.Draft : StartMode.Again,
                });
                this.deps.notifyTicket(detail.id);
                return { result: null, undo: null };
            }
            case 'stopTicket': {
                const ticket = await this.ticket(ctx, proposal.ticketId);
                const detail = await this.deps.actOnTicket.execute({
                    ...this.where(ctx, ticket),
                    action: TicketAction.Stop,
                });
                this.deps.notifyTicket(detail.id);
                return { result: null, undo: null };
            }
            case 'rerunStep': {
                const ticket = await this.ticket(ctx, proposal.ticketId);
                const detail = await this.deps.rerunStep.execute({
                    ...this.where(ctx, ticket),
                    nodeId: proposal.nodeId,
                    mode: proposal.mode,
                    note: proposal.note,
                });
                this.deps.notifyTicket(detail.id);
                return { result: null, undo: null };
            }
            case 'answerInbox': {
                const item = await this.deps.answerInboxItem.execute({
                    userId: ctx.userId,
                    workspaceId: ctx.workspaceId,
                    itemId: proposal.itemId,
                    answer: proposal.answer,
                });
                this.deps.notifyTicket(item.ticketId);
                return { result: null, undo: null };
            }
            case 'actOnInbox': {
                const item = await this.deps.actOnInboxItem.execute({
                    userId: ctx.userId,
                    workspaceId: ctx.workspaceId,
                    itemId: proposal.itemId,
                    act: proposal.act,
                });
                this.deps.notifyTicket(item.ticketId);
                return { result: null, undo: null };
            }
            case 'updateTicket':
            case 'agentNote':
                return this.update(ctx, proposal);
            case 'pinAgents': {
                const ticket = await this.ticket(ctx, proposal.ticketId);
                await this.deps.setPinAgents.execute({
                    ...this.where(ctx, ticket),
                    pinAgents: proposal.pinAgents,
                });
                return {
                    result: null,
                    undo: {
                        type: 'pinAgents',
                        projectId: ticket.projectId,
                        number: ticket.number,
                        pinAgents: ticket.pinAgents,
                    },
                };
            }
            default:
                throw new ProposalRefused(`${proposal.kind} is not a ticket proposal.`);
        }
    }

    private async create(
        ctx: ProposalContext,
        proposal: ProposalOf<'createTicket'>,
    ): Promise<Applied> {
        const made = await this.deps.createTicket.execute({
            userId: ctx.userId,
            workspaceId: ctx.workspaceId,
            projectId: proposal.projectId,
            ticket: CreateTicketInput.parse({
                title: proposal.ticketTitle,
                description: proposal.description,
                type: proposal.type,
                labels: proposal.labels,
                repos: proposal.repos,
                start: proposal.start,
                pipelineId: proposal.pipelineId,
                parentNumber: proposal.parentNumber,
                memoryIds: proposal.memoryIds,
                pinAgents: proposal.pinAgents,
            }),
        });
        if (proposal.priority !== null) {
            await this.deps.updateTicketByPerson.execute({
                ...this.where(ctx, made),
                update: { priority: proposal.priority },
            });
        }
        if (proposal.start) this.deps.notifyTicket(made.id);
        return {
            result: {
                place: null,
                itemId: made.id,
                name: made.key,
                repositoryId: null,
                workerId: null,
                path: `/projects/${made.projectId}/tickets/${made.number}`,
                prUrl: null,
                openedInEditor: false,
            },
            undo: proposal.start
                ? null
                : { type: 'deleteDraft', projectId: made.projectId, number: made.number },
        };
    }

    private async update(
        ctx: ProposalContext,
        proposal: ProposalOf<'updateTicket'> | ProposalOf<'agentNote'>,
    ): Promise<Applied> {
        const ticket = await this.ticket(ctx, proposal.ticketId);
        const update: UpdateTicketToolInput =
            proposal.kind === 'agentNote'
                ? { section: { title: proposal.section, body: proposal.body } }
                : {
                      ...(proposal.newTitle === undefined ? {} : { title: proposal.newTitle }),
                      ...(proposal.type === undefined ? {} : { type: proposal.type }),
                      ...(proposal.priority === undefined ? {} : { priority: proposal.priority }),
                      ...(proposal.labels === undefined ? {} : { labels: proposal.labels }),
                  };
        const { before } = await this.deps.updateTicketByPerson.execute({
            ...this.where(ctx, ticket),
            update,
        });
        return {
            result: null,
            undo: {
                type: 'restoreTicket',
                projectId: ticket.projectId,
                number: ticket.number,
                fields: before,
            },
        };
    }

    async undo(person: Person, _proposal: ChatSuggestion, record: UndoRecord): Promise<void> {
        const where = {
            userId: person.userId,
            workspaceId: person.workspaceId,
            projectId: String(record['projectId']),
            number: String(record['number']),
        };
        switch (record.type) {
            case 'deleteDraft':
                await this.deps.deleteDraft.execute(where);
                return;
            case 'restoreTicket':
                await this.deps.updateTicketByPerson.restore({
                    ...where,
                    fields: record['fields'] as TicketEditableFields,
                });
                return;
            case 'pinAgents':
                await this.deps.setPinAgents.execute({
                    ...where,
                    pinAgents: record['pinAgents'] === true,
                });
                return;
            default:
                throw new ProposalRefused('This change cannot be undone.');
        }
    }
}

function nextLabels(labels: readonly string[], change: { add: string[]; remove: string[] }) {
    const next = [...labels];
    for (const label of change.add) {
        if (!next.some((one) => one.toLowerCase() === label.toLowerCase())) next.push(label);
    }
    return next.filter(
        (one) => !change.remove.some((label) => label.toLowerCase() === one.toLowerCase()),
    );
}

function actWords(act: ProposalOf<'actOnInbox'>['act'], key: string): string {
    switch (act.action) {
        case 'retry':
            return `Runs ${key}'s stuck step again`;
        case 'continue':
            return `Goes on from ${key}'s stuck step with output ${act.output}`;
        case 'stop':
            return `Stops ${key}`;
        case 'raiseBudget':
            return `Raises ${key}'s max spend by $${act.amountUsd} and goes on`;
        case 'continueOnce':
            return `Lets ${key} go on for one more job`;
        case 'skipSubTicket':
            return `Leaves sub-ticket ${act.subTicket} out of ${key}'s merge`;
    }
}
