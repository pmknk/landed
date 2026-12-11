import {
    MAX_TICKET_TITLE_LENGTH,
    taskGraphOf,
    type CreateTaskInput,
    type TicketDetail,
} from '@landed/contracts';
import type { Library } from '../../domain/ports/library';
import type { People } from '../../domain/ports/people';
import type { Projects } from '../../domain/ports/projects';
import type { Repositories } from '../../domain/ports/repositories';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import { TicketNotFound, UnknownTaskAgent } from '../../domain/run.errors';
import { Ticket } from '../../domain/ticket/ticket.aggregate';
import { memberOf } from '../access/run-access';
import { advance, type EngineDeps } from '../engine/carry-out';
import { catalogOf, libraryUsedBy, ticketReposOf } from './create-ticket.use-case';
import { detailOf } from './ticket-view';

/** A task's title: its first line, cut to a ticket title's length. */
export function taskTitleOf(task: string): string {
    const line = task.trim().split(/\r?\n/)[0]?.trim() ?? '';
    return line.length > MAX_TICKET_TITLE_LENGTH
        ? `${line.slice(0, MAX_TICKET_TITLE_LENGTH - 1)}…`
        : line;
}

/**
 * Any member gives an agent a task from the Inbox: it runs at once as a one-block ticket of
 * kind `task` in the project, with the project's next number. With "Ask me before it
 * finishes", the agent's answer comes to the Inbox first. An agent the workspace does not have
 * is refused with `UnknownTaskAgent`. The agent works in the project's default repositories.
 */
export class CreateTask {
    constructor(
        private readonly deps: EngineDeps & {
            transaction: RunTransaction;
            projects: Projects;
            library: Library;
            people: People;
            repositories: Repositories;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        task: CreateTaskInput;
    }): Promise<TicketDetail> {
        const project = await this.deps.projects.get(
            input.userId,
            input.workspaceId,
            input.task.projectId,
        );
        const member = await memberOf(this.deps.people, input, () => new TicketNotFound());
        const contents = await this.deps.library.contentsOf(input.userId, input.workspaceId);
        if (!contents.agents.some(({ id }) => id === input.task.agentId)) {
            throw new UnknownTaskAgent();
        }
        const graph = taskGraphOf(input.task);
        const library = libraryUsedBy(graph, contents);
        const repositories = await catalogOf(this.deps.repositories, input.workspaceId);
        const defaultRepos = ticketReposOf(null, project, repositories);

        return this.deps.transaction.runLocked(`project:${project.id}`, async (scope) => {
            const ticket = Ticket.create({
                kind: 'task',
                parent: null,
                id: this.deps.ids.next(),
                workspaceId: input.workspaceId,
                projectId: project.id,
                projectKey: project.key,
                number: await scope.tickets.nextNumber(project.id),
                title: taskTitleOf(input.task.task),
                description: input.task.task,
                createdBy: member.userId,
                createdByName: member.name,
                workerId: null,
                repositories,
                defaultRepos,
                repos: defaultRepos,
                pipelineVersion: 0,
                graph,
                library,
                // A task follows its project's max spend per ticket.
                budgetUsd: project.maxSpendPerTicketUsd,
                createdAt: this.deps.clock.now(),
            });
            await scope.tickets.add(ticket);
            await advance(scope, ticket, { type: 'start' }, this.deps);
            return detailOf(
                ticket,
                await scope.jobs.listByTicket(ticket.id),
                await scope.inbox.listOpenByTicket(ticket.id),
            );
        });
    }
}
