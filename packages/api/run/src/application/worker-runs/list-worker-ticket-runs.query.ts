import type { WorkerRecentSession, WorkerTicketRun, WorkerTicketRuns } from '@landed/contracts';
import { TicketNotFound } from '../../domain/run.errors';
import type { JobRepository } from '../../domain/ports/job.repository';
import type { People } from '../../domain/ports/people';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import type { Ticket } from '../../domain/ticket/ticket.aggregate';
import { memberOf } from '../access/run-access';
import { summaryOf } from '../tickets/ticket-view';

/** How many of the worker's latest tickets are looked at. */
const TICKETS_LOOKED_AT = 30;
/** How many recent Claude sessions are listed. */
const RECENT_SESSIONS = 10;

const GOING = new Set(['running', 'waiting', 'stuck']);

/**
 * The tickets pinned to a worker, for any member of the workspace (anyone else: 404
 * `TicketNotFound`): the ones going now, the latest ones, and the latest Claude Code sessions of
 * their agent steps, so a terminal can open on a ticket's worktree and `claude --resume` them.
 */
export class ListWorkerTicketRuns {
    constructor(
        private readonly deps: {
            tickets: TicketRepository;
            jobs: JobRepository;
            people: People;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        workerId: string;
    }): Promise<WorkerTicketRuns> {
        await memberOf(this.deps.people, input, () => new TicketNotFound());
        if (!/^[0-9a-f-]{36}$/i.test(input.workerId))
            return { running: [], recent: [], recentSessions: [] };
        const tickets = await this.deps.tickets.listByWorker(
            input.workspaceId,
            input.workerId,
            TICKETS_LOOKED_AT,
        );
        const sessions: WorkerRecentSession[] = [];
        const runs: WorkerTicketRun[] = [];
        for (const ticket of tickets) {
            const jobs = (await this.deps.jobs.listByTicket(ticket.id))
                .filter((job) => job.payload.kind === 'agent' && job.sessionId !== null)
                .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
            const repositoryKey = primaryRepository(ticket);
            for (const job of jobs) {
                sessions.push({
                    sessionId: job.sessionId ?? '',
                    ticketKey: ticket.key,
                    ticketTitle: ticket.title,
                    stepTitle: job.payload.node.title,
                    repositoryKey,
                    at: (job.finishedAt ?? job.heartbeatAt ?? job.createdAt).toISOString(),
                });
            }
            const summary = summaryOf(ticket);
            runs.push({
                ticketId: ticket.id,
                projectId: ticket.projectId,
                key: ticket.key,
                title: ticket.title,
                status: summary.status,
                currentNodeTitle: summary.currentNodeTitle,
                repositoryKey,
                branch: `landed/${ticket.key}`,
                sessionId: jobs[0]?.sessionId ?? null,
                updatedAt: ticket.updatedAt.toISOString(),
            });
        }
        sessions.sort((a, b) => b.at.localeCompare(a.at));
        return {
            running: runs.filter(({ status }) => GOING.has(status)),
            recent: runs,
            recentSessions: sessions.slice(0, RECENT_SESSIONS),
        };
    }
}

/** The ticket's primary repository key: its chosen ones first, then its project's defaults. */
function primaryRepository(ticket: Ticket): string | null {
    return ticket.repos[0] ?? ticket.defaultRepos[0] ?? null;
}
