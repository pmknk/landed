import { JobKind, type TestEnvironmentEntry } from '@landed/contracts';
import type { ListTestEnvironments } from '@landed/library';
import type {
    ChatRepository,
    JobRepository,
    Repositories,
    TestRunRepository,
    TicketRepository,
    Workers,
} from '@landed/run';
import type {
    TestEnvironments,
    TestJob,
    TestJobs,
    TestTicket,
    TestTickets,
    TestWorkers,
} from '@landed/testing';

// The testing context's ports on the run and library contexts' public pieces: only what tests
// need of a job, a ticket, a worker or a skill crosses over.

type RunTicket = NonNullable<Awaited<ReturnType<TicketRepository['get']>>>;

const ticketOf = (ticket: RunTicket): TestTicket => ({
    id: ticket.id,
    key: ticket.key,
    title: ticket.title,
    projectId: ticket.projectId,
    done: ticket.run.status === 'done',
});

/** Tickets, by the run context's repository. */
export class RunTestTickets implements TestTickets {
    constructor(private readonly tickets: TicketRepository) {}

    async get(workspaceId: string, ticketId: string): Promise<TestTicket | null> {
        const ticket = await this.tickets.get(workspaceId, ticketId);
        return ticket === null ? null : ticketOf(ticket);
    }

    async many(workspaceId: string, ticketIds: readonly string[]): Promise<TestTicket[]> {
        const found = await Promise.all(ticketIds.map((id) => this.get(workspaceId, id)));
        return found.filter((ticket): ticket is TestTicket => ticket !== null);
    }
}

/** The workspace's workers, by the run context's port. */
export class RunTestWorkers implements TestWorkers {
    constructor(private readonly workers: Workers) {}

    async list(workspaceId: string) {
        return (await this.workers.list(workspaceId)).map(({ id, name, online }) => ({
            id,
            name,
            online,
        }));
    }
}

/** A running job of the calling worker, as the run context stores it. */
export class RunTestJobs implements TestJobs {
    constructor(
        private readonly deps: {
            jobs: JobRepository;
            tickets: TicketRepository;
            testRuns: TestRunRepository;
            chats: ChatRepository;
        },
    ) {}

    async runningJobOf(
        worker: { workerId: string; workspaceId: string },
        jobId: string,
    ): Promise<TestJob | null> {
        if (!/^[0-9a-f-]{36}$/i.test(jobId)) return null;
        const job = await this.deps.jobs.get(jobId);
        if (
            job === null ||
            job.over ||
            job.workerId !== worker.workerId ||
            job.workspaceId !== worker.workspaceId
        ) {
            return null;
        }
        const payload = job.payload;
        const base = {
            id: job.id,
            workspaceId: job.workspaceId,
            workerId: worker.workerId,
            projectId: payload.project?.id ?? null,
            stepTitle: payload.node.title,
            agentName: payload.agent?.agent.name ?? null,
        };
        if (payload.kind === JobKind.enum.chat && payload.chat !== null) {
            const conversation = await this.deps.chats.getConversation(payload.chat.conversationId);
            const agentChat = payload.agent !== null;
            return {
                ...base,
                // Ask AI reads tests; a chat with an agent may run them too.
                kind: agentChat ? 'chat' : 'askAi',
                access: agentChat ? (payload.agent?.tests?.access ?? 'run') : 'read',
                tests: payload.agent?.tests ?? null,
                ticket: null,
                stepTitle: agentChat ? 'Chat' : 'Ask AI',
                userId: conversation?.userId ?? null,
            };
        }
        if (payload.kind !== JobKind.enum.agent || payload.agent === null) return null;
        const tests = payload.agent.tests;
        if (payload.testRun !== null) {
            const testRun = await this.deps.testRuns.get(payload.testRun.id);
            return {
                ...base,
                kind: 'agent',
                access: tests?.access ?? 'none',
                tests,
                ticket: null,
                userId: testRun?.createdBy ?? null,
            };
        }
        // A child run's tests are its top ticket's.
        let ticket = await this.deps.tickets.get(job.workspaceId, job.ticketId);
        for (let depth = 0; depth < 10 && ticket !== null && ticket.parent !== null; depth += 1) {
            const parent = await this.deps.tickets.get(job.workspaceId, ticket.parent.ticketId);
            if (parent === null) break;
            ticket = parent;
        }
        return {
            ...base,
            kind: 'agent',
            access: tests?.access ?? 'none',
            tests,
            ticket: ticket === null ? null : ticketOf(ticket),
            projectId: ticket?.projectId ?? base.projectId,
            userId: ticket?.createdBy ?? null,
        };
    }
}

/** Test environments: library's skills, placed by repository key and worker name. */
export class LibraryTestEnvironments implements TestEnvironments {
    constructor(
        private readonly deps: {
            list: ListTestEnvironments;
            repositories: Repositories;
            workers: Workers;
        },
    ) {}

    async list(workspaceId: string): Promise<TestEnvironmentEntry[]> {
        const [placed, repositories, workers] = await Promise.all([
            this.deps.list.execute(workspaceId),
            this.deps.repositories.list(workspaceId),
            this.deps.workers.list(workspaceId),
        ]);
        return placed.map(({ environment, place, folder }) => ({
            ...environment,
            folder,
            ...(place.kind === 'landed'
                ? { place: 'landed', skillId: place.skillId }
                : place.kind === 'repo'
                  ? {
                        place: `repo:${repositories.find(({ id }) => id === place.repositoryId)?.key ?? place.repositoryId}`,
                        skillId: folder,
                    }
                  : {
                        place: `machine:${workers.find(({ id }) => id === place.workerId)?.name ?? place.workerId}`,
                        skillId: folder,
                    }),
        }));
    }
}
