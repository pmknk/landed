import type { TicketDetail, UpdateTicketInput } from '@landed/contracts';
import { TicketNotDraft, TicketNotFinished, TicketNotFound } from '../../domain/run.errors';
import type { People } from '../../domain/ports/people';
import type { Projects } from '../../domain/ports/projects';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import { memberOf } from '../access/run-access';
import { advance, type EngineDeps } from '../engine/carry-out';
import { snapshotFor, ticketTypeOf, type StartDeps } from './create-ticket.use-case';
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
 * Any member edits a draft's title, description, type and labels. A ticket that started is
 * refused with `TicketNotDraft`, a type the project does not have with `UnknownTicketType`.
 */
export class EditDraft {
    constructor(
        private readonly deps: EngineDeps & {
            transaction: RunTransaction;
            tickets: TicketRepository;
            projects: Projects;
            people: People;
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
        const found = await ticketByNumber(this.deps.tickets, input);
        return this.deps.transaction.runLocked(`ticket:${found.id}`, async (scope) => {
            const ticket = await ticketByNumber(scope.tickets, input);
            if (!ticket.isDraft) throw new TicketNotDraft();
            ticket.edit({ ...input.ticket, type }, this.deps.clock.now());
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

/** How a ticket is started: a draft for the first time, or a finished one again. */
export const StartMode = { Draft: 'draft', Again: 'again' } as const;
export type StartMode = (typeof StartMode)[keyof typeof StartMode];

/**
 * Any member starts a draft (`TicketNotDraft` otherwise), or starts a pipeline ticket that is
 * done or stopped again (`TicketNotFinished` otherwise). Either way it copies the project's
 * worker, pipeline and library items as they are now and runs from Start; a run started again
 * keeps the earlier ones as Run 1, Run 2… The project needs a worker (`ProjectNeedsWorker`) and a
 * saved pipeline without problems (`PipelineNotReady`).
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

    async execute(input: TicketInput & { mode: StartMode }): Promise<TicketDetail> {
        const project = await this.deps.projects.get(
            input.userId,
            input.workspaceId,
            input.projectId,
        );
        await memberOf(this.deps.people, input, () => new TicketNotFound());
        const found = await ticketByNumber(this.deps.tickets, input);
        const check = (ticket: typeof found) => {
            if (input.mode === StartMode.Draft && !ticket.isDraft) throw new TicketNotDraft();
            if (
                input.mode === StartMode.Again &&
                (!ticket.finished || ticket.kind !== 'pipeline')
            ) {
                throw new TicketNotFinished();
            }
        };
        check(found);
        const snapshot = await snapshotFor(this.deps, project, input);
        return this.deps.transaction.runLocked(`ticket:${found.id}`, async (scope) => {
            const ticket = await ticketByNumber(scope.tickets, input);
            check(ticket);
            ticket.begin(snapshot, this.deps.clock.now());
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
