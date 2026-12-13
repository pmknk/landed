import {
    UpdateTicketToolInput,
    type TicketDetail,
    type UpdateTicketInput,
} from '@landed/contracts';
import {
    AgentTicketUpdateRefused,
    type AgentEditableFields,
} from '../../domain/ticket/agent-ticket-update';
import {
    InvalidTicketUpdate,
    TicketNotDraft,
    TicketNotFinished,
    TicketNotFound,
    UnknownTicketRepository,
} from '../../domain/run.errors';
import type { People } from '../../domain/ports/people';
import type { Projects } from '../../domain/ports/projects';
import type { Repositories } from '../../domain/ports/repositories';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import { memberOf } from '../access/run-access';
import { advance, type EngineDeps } from '../engine/carry-out';
import {
    catalogOf,
    chosenPipeline,
    snapshotFor,
    ticketReposOf,
    ticketTypeOf,
    type StartDeps,
} from './create-ticket.use-case';
import { ticketByNumber } from './ticket-lookup';
import { detailOf } from './ticket-view';

/** Which ticket of which project, by its number, and who asks. */
interface TicketInput {
    readonly userId: string;
    readonly workspaceId: string;
    readonly projectId: string;
    readonly number: string;
}

/**
 * Any member edits a draft's title, description, type, labels and repositories (the project's
 * defaults when none are chosen). A ticket that started is refused with `TicketNotDraft`, a
 * type the project does not have with `UnknownTicketType`, a repository the workspace does not
 * have with `UnknownTicketRepository`.
 */
export class EditDraft {
    constructor(
        private readonly deps: EngineDeps & {
            transaction: RunTransaction;
            tickets: TicketRepository;
            projects: Projects;
            people: People;
            repositories: Repositories;
        },
    ) {}

    async execute(input: TicketInput & { ticket: UpdateTicketInput }): Promise<TicketDetail> {
        const project = await this.deps.projects.get(
            input.userId,
            input.workspaceId,
            input.projectId,
        );
        await memberOf(this.deps.people, input, () => new TicketNotFound());
        const type = ticketTypeOf(project, input.ticket.type);
        const catalog = await catalogOf(this.deps.repositories, input.workspaceId);
        const repos = ticketReposOf(input.ticket.repos, project, catalog);
        const found = await ticketByNumber(this.deps.tickets, input);
        return this.deps.transaction.runLocked(`ticket:${found.id}`, async (scope) => {
            const ticket = await ticketByNumber(scope.tickets, input);
            if (!ticket.isDraft) throw new TicketNotDraft();
            ticket.edit({ ...input.ticket, type, repos }, this.deps.clock.now());
            await scope.tickets.save(ticket);
            return detailOf(ticket, [], []);
        });
    }
}

/**
 * Any member turns "Pin agent versions" on or off, on a ticket in any state: its next jobs go
 * by it (a job already built keeps its agent). Sub-tickets made later take it from it.
 */
export class SetPinAgents {
    constructor(
        private readonly deps: EngineDeps & {
            transaction: RunTransaction;
            tickets: TicketRepository;
            people: People;
        },
    ) {}

    async execute(input: TicketInput & { pinAgents: boolean }): Promise<TicketDetail> {
        await memberOf(this.deps.people, input, () => new TicketNotFound());
        const found = await ticketByNumber(this.deps.tickets, input);
        return this.deps.transaction.runLocked(`ticket:${found.id}`, async (scope) => {
            const ticket = await ticketByNumber(scope.tickets, input);
            ticket.setPinAgents(input.pinAgents, this.deps.clock.now());
            await scope.tickets.save(ticket);
            return detailOf(ticket, [], []);
        });
    }
}

/** Any member deletes a draft; a ticket that started is refused with `TicketNotDraft`. */
export class DeleteDraft {
    constructor(
        private readonly deps: {
            transaction: RunTransaction;
            tickets: TicketRepository;
            projects: Projects;
            people: People;
        },
    ) {}

    async execute(input: TicketInput): Promise<void> {
        await this.deps.projects.get(input.userId, input.workspaceId, input.projectId);
        await memberOf(this.deps.people, input, () => new TicketNotFound());
        const found = await ticketByNumber(this.deps.tickets, input);
        await this.deps.transaction.runLocked(`ticket:${found.id}`, async (scope) => {
            const ticket = await ticketByNumber(scope.tickets, input);
            if (!ticket.isDraft) throw new TicketNotDraft();
            await scope.tickets.delete(ticket);
        });
    }
}

/**
 * How a ticket is started: a draft for the first time, a finished one again with its pipeline,
 * or a draft or finished one with another of the project's pipelines ("Run pipeline").
 */
export const StartMode = { Draft: 'draft', Again: 'again', Pipeline: 'pipeline' } as const;
export type StartMode = (typeof StartMode)[keyof typeof StartMode];

/**
 * Any member starts a draft (`TicketNotDraft` otherwise), starts a pipeline ticket that is
 * done or stopped again (`TicketNotFinished` otherwise), or runs one of the project's pipelines
 * on a draft or a finished pipeline ticket (`TicketNotFinished` while it runs,
 * `UnknownTicketPipeline` for a pipeline the project does not have). Either way it copies the
 * workspace's repositories, the project's default ones, the pipeline and library items as they
 * are now and runs from Start, on the same branch and worker; a run started again keeps the
 * earlier ones as Run 1, Run 2… The pipeline must be saved without problems
 * (`PipelineNotReady`), and the ticket's repositories must still be in the workspace
 * (`UnknownTicketRepository`).
 */
export class StartTicket {
    constructor(
        private readonly deps: EngineDeps &
            StartDeps & {
                transaction: RunTransaction;
                tickets: TicketRepository;
                projects: Projects;
                people: People;
            },
    ) {}

    async execute(
        input: TicketInput & { mode: StartMode; pipelineId?: string },
    ): Promise<TicketDetail> {
        const project = await this.deps.projects.get(
            input.userId,
            input.workspaceId,
            input.projectId,
        );
        const member = await memberOf(this.deps.people, input, () => new TicketNotFound());
        const found = await ticketByNumber(this.deps.tickets, input);
        const check = (ticket: typeof found) => {
            if (input.mode === StartMode.Draft && !ticket.isDraft) throw new TicketNotDraft();
            if (
                input.mode === StartMode.Again &&
                (!ticket.finished || ticket.kind !== 'pipeline')
            ) {
                throw new TicketNotFinished();
            }
            if (
                input.mode === StartMode.Pipeline &&
                ((!ticket.finished && !ticket.isDraft) || ticket.kind !== 'pipeline')
            ) {
                throw new TicketNotFinished();
            }
        };
        check(found);
        const pipelineId =
            input.mode === StartMode.Pipeline && input.pipelineId !== undefined
                ? (await chosenPipeline(this.deps, input, input.pipelineId, found)).id
                : found.pipelineId;
        const snapshot = await snapshotFor(this.deps, project, input, pipelineId);
        return this.deps.transaction.runLocked(`ticket:${found.id}`, async (scope) => {
            const ticket = await ticketByNumber(scope.tickets, input);
            check(ticket);
            const keys = new Set(snapshot.repositories.map(({ key }) => key));
            if (ticket.repos.some((key) => !keys.has(key))) throw new UnknownTicketRepository();
            ticket.begin(snapshot, this.deps.clock.now(), member.name);
            await scope.tickets.save(ticket);
            await advance(scope, ticket, { type: 'start' }, this.deps);
            return detailOf(
                ticket,
                await scope.jobs.listByTicket(ticket.id),
                await scope.inbox.listOpenByTicket(ticket.id),
            );
        });
    }
}

/** What a person's update of a ticket may restore: the fields as they were before it. */
export type TicketEditableFields = Partial<AgentEditableFields>;

/**
 * Any member sets a ticket's labels, priority, type or title, or writes an Agent notes section
 * (Ask AI's proposals), on a ticket in any state, by the rules of an agent's `update_ticket`
 * (a refusal is `InvalidTicketUpdate` with why). Answers what changed and the fields as they
 * were before, so Undo can put them back with `restore`.
 */
export class UpdateTicketByPerson {
    constructor(
        private readonly deps: EngineDeps & {
            transaction: RunTransaction;
            tickets: TicketRepository;
            projects: Projects;
            people: People;
        },
    ) {}

    async execute(
        input: TicketInput & { update: UpdateTicketToolInput },
    ): Promise<{ changes: string[]; before: TicketEditableFields; ticket: TicketDetail }> {
        const project = await this.deps.projects.get(
            input.userId,
            input.workspaceId,
            input.projectId,
        );
        const member = await memberOf(this.deps.people, input, () => new TicketNotFound());
        const update = UpdateTicketToolInput.parse(input.update);
        const found = await ticketByNumber(this.deps.tickets, input);
        return this.deps.transaction.runLocked(`ticket:${found.id}`, async (scope) => {
            const ticket = await ticketByNumber(scope.tickets, input);
            const before: TicketEditableFields = {
                title: ticket.title,
                type: ticket.type,
                labels: [...ticket.labels],
                priority: ticket.priority,
                agentNotes: [...ticket.agentNotes],
            };
            let changes: string[];
            try {
                changes = ticket.updateByPerson(
                    update,
                    member.name,
                    project.ticketTypes,
                    this.deps.clock.now(),
                );
            } catch (error) {
                if (error instanceof AgentTicketUpdateRefused) {
                    throw new InvalidTicketUpdate(error.message);
                }
                throw error;
            }
            if (changes.length > 0) await scope.tickets.save(ticket);
            return { changes, before, ticket: detailOf(ticket, [], []) };
        });
    }

    /** Undo: puts the fields back as they were. */
    async restore(input: TicketInput & { fields: TicketEditableFields }): Promise<void> {
        await memberOf(this.deps.people, input, () => new TicketNotFound());
        const found = await ticketByNumber(this.deps.tickets, input);
        await this.deps.transaction.runLocked(`ticket:${found.id}`, async (scope) => {
            const ticket = await ticketByNumber(scope.tickets, input);
            ticket.restoreEditable(input.fields, this.deps.clock.now());
            await scope.tickets.save(ticket);
        });
    }
}
