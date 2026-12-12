import {
    PipelineNodeKind,
    UpdateTicketToolInput,
    type UpdateTicketToolAnswer,
} from '@landed/contracts';
import type { JobRepository } from '../../domain/ports/job.repository';
import type { Projects } from '../../domain/ports/projects';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import { JobOver } from '../../domain/run.errors';
import { AgentTicketUpdateRefused } from '../../domain/ticket/agent-ticket-update';
import type { Clock } from '@landed/kernel';
import { jobOfWorker, type CallingWorker } from '../worker-jobs/worker-job-access';

type Deps = {
    transaction: RunTransaction;
    jobs: JobRepository;
    projects: Projects;
    clock: Clock;
};

const refusal = (error: string): UpdateTicketToolAnswer => ({ changes: [], error });

/**
 * An agent of a block that "May update the ticket" called `update_ticket`: only the worker
 * that runs the job, only while the job runs, and only on the job's own ticket (a child run's
 * step may not). The ticket changes what was asked (`Ticket.updateByAgent`: an Agent notes
 * section by title, the description appended to, labels, a type of the project's, priority,
 * title) and the block's run gets a `ticketUpdated` event. A refusal changes nothing and says
 * why, in words the agent reads.
 */
export class UpdateTicketByAgent {
    constructor(private readonly deps: Deps) {}

    async execute(input: {
        worker: CallingWorker;
        jobId: string;
        request: unknown;
    }): Promise<UpdateTicketToolAnswer> {
        const found = await jobOfWorker(this.deps.jobs, input.worker, input.jobId);
        if (found.over) throw new JobOver();
        const parsed = UpdateTicketToolInput.safeParse(input.request);
        if (!parsed.success) {
            return refusal(
                `The ticket was not updated: ${parsed.error.issues
                    .slice(0, 5)
                    .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
                    .join('; ')}`,
            );
        }
        return this.deps.transaction.runLocked(`ticket:${found.ticketId}`, async (scope) => {
            const job = await jobOfWorker(scope.jobs, input.worker, input.jobId);
            if (job.over) throw new JobOver();
            const ticket = await scope.tickets.get(job.workspaceId, job.ticketId);
            const run = ticket?.runOf(job.runId);
            const node = ticket?.runGraph.nodes.find(({ id }) => id === run?.nodeId);
            if (
                ticket === null ||
                ticket.kind === 'child' ||
                run === undefined ||
                node?.kind !== PipelineNodeKind.enum.agent ||
                !node.mayUpdateTicket
            ) {
                return refusal('This step may not update the ticket.');
            }
            const project = await this.deps.projects.get(
                ticket.createdBy,
                ticket.workspaceId,
                ticket.projectId,
            );
            const agent = job.payload.agent?.agent;
            try {
                const changes = ticket.updateByAgent(
                    parsed.data,
                    {
                        agentName: agent?.name ?? node.title,
                        agentVersion: run.agentVersion,
                        nodeId: node.id,
                        blockTitle: node.title,
                        runId: run.id,
                    },
                    project.ticketTypes,
                    this.deps.clock.now(),
                );
                if (changes.length > 0) await scope.tickets.save(ticket);
                return { changes, error: null };
            } catch (error) {
                if (error instanceof AgentTicketUpdateRefused) return refusal(error.message);
                throw error;
            }
        });
    }
}
