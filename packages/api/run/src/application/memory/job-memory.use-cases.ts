import {
    AgentMemoriesMode,
    JobKind,
    MemoryUseHow,
    READ_MEMORY_TOOL,
    SAVE_MEMORY_TOOL,
    type JobMemoryAnswer,
    type JobMemoryContext,
    type JobMemorySaveInput,
} from '@landed/contracts';
import type { Job } from '../../domain/job/job.aggregate';
import type { ChatRepository } from '../../domain/ports/chat.repository';
import type { JobRepository } from '../../domain/ports/job.repository';
import type { Memories, MemoryForJob, MemoryScopeOfJob } from '../../domain/ports/memories';
import type { Projects } from '../../domain/ports/projects';
import type { TestRunRepository } from '../../domain/ports/test-run.repository';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import { JobNotFound, JobOver } from '../../domain/run.errors';
import type { Ticket } from '../../domain/ticket/ticket.aggregate';
import { jobOfWorker, type CallingWorker } from '../worker-jobs/worker-job-access';

/** Who calls a memory tool: the worker, for one of its agent jobs. */
export interface MemoryCaller {
    readonly worker: CallingWorker;
    readonly jobId: string;
}

/** What a job's memory tools work with: the job, where it works, its ticket and its person. */
interface JobMemoryScope {
    readonly job: Job;
    readonly scope: MemoryScopeOfJob;
    readonly ticket: Ticket | null;
    /** The person the job works for: its ticket's or test run's creator. */
    readonly userId: string | null;
}

const short = (memory: MemoryForJob) =>
    `- ${memory.entry.name} — ${memory.entry.description} (${memory.entry.scope})`;

/**
 * The memory tools of an agent job, for the worker that runs it (contracts
 * `library/memory.schema.ts`): the memories it starts with, `read_memory`, `search_memory` and
 * `save_memory` (only when its block may save). Only a running agent job of the calling worker
 * may ask (`JobNotFound`, `JobOver` otherwise). Each memory a job is given in full or opens is
 * recorded once, with its ticket and run.
 */
export class JobMemoryTools {
    constructor(
        private readonly deps: {
            jobs: JobRepository;
            tickets: TicketRepository;
            testRuns: TestRunRepository;
            projects: Projects;
            memories: Memories;
            /** Chats' agents: whose chat it is. */
            chats?: ChatRepository;
        },
    ) {}

    /** What the job starts with; records the pinned ones as used. */
    async context(caller: MemoryCaller): Promise<JobMemoryContext> {
        const at = await this.scopeOf(caller);
        const memory = at.job.payload.agent?.memory ?? { alwaysReads: [], canSave: false };
        const { index, pinned } = await this.deps.memories.contextOf(at.scope, {
            ticketId: at.ticket?.id ?? null,
            alwaysReads: memory.alwaysReads,
        });
        for (const one of pinned) await this.recordUse(at, one.id, one.how);
        return {
            index: index.map(({ entry }) => entry),
            pinned: pinned.map(({ entry, body, how }) => ({ ...entry, body, how })),
            canSave: memory.canSave,
            needsApproval: memory.canSave ? !(await this.savesDirectly(at)) : true,
        };
    }

    /** `read_memory`: the memory's text, or why there is none. */
    async read(caller: MemoryCaller, name: string): Promise<JobMemoryAnswer> {
        const at = await this.scopeOf(caller);
        const memory = await this.deps.memories.read(at.scope, name);
        if (memory === null) {
            return {
                text: `There is no memory named "${name}". Use search_memory to find one.`,
                isError: true,
            };
        }
        await this.recordUse(at, memory.id, MemoryUseHow.enum.opened);
        return {
            text: `# ${memory.entry.name}\n\n${memory.entry.description}\n\n---\n\n${memory.body}`,
            isError: false,
        };
    }

    /** `search_memory`: the matching memories' names and descriptions. */
    async search(caller: MemoryCaller, query: string): Promise<JobMemoryAnswer> {
        const at = await this.scopeOf(caller);
        const found = await this.deps.memories.search(at.scope, query);
        return {
            text:
                found.length === 0
                    ? `No memory matches "${query}".`
                    : `${found.map(short).join('\n')}\n\nOpen one with read_memory.`,
            isError: false,
        };
    }

    /** `save_memory`: a draft (or approved, when the project saves directly). */
    async save(caller: MemoryCaller, input: JobMemorySaveInput): Promise<JobMemoryAnswer> {
        const at = await this.scopeOf(caller);
        const agent = at.job.payload.agent;
        if (agent === null || !agent.memory.canSave) {
            return {
                text: `This block may not save memories (${SAVE_MEMORY_TOOL} is off).`,
                isError: true,
            };
        }
        const approved = await this.savesDirectly(at);
        const saved = await this.deps.memories.save(
            at.scope,
            input,
            {
                agentName: agent.agent.name,
                nodeTitle: at.job.payload.node.title,
                ticketId: at.ticket?.id ?? null,
                ticketKey: at.ticket?.key ?? null,
                run: at.job.payload.attempt,
            },
            approved,
        );
        if ('error' in saved) return { text: saved.error, isError: true };
        return {
            text:
                saved.status === 'approved'
                    ? `Saved "${saved.memory.entry.name}" (${saved.memory.entry.scope}). Later runs see it.`
                    : `Saved "${saved.memory.entry.name}" as a draft (${saved.memory.entry.scope}); a person approves it before later runs see it. Use ${READ_MEMORY_TOOL} for approved memories.`,
            isError: false,
        };
    }

    private async recordUse(at: JobMemoryScope, memoryId: string, how: MemoryUseHow) {
        await this.deps.memories.recordUse({
            workspaceId: at.scope.workspaceId,
            memoryId,
            how,
            ticketId: at.ticket?.id ?? null,
            ticketKey: at.ticket?.key ?? null,
            projectId: at.scope.projectId,
            jobId: at.job.id,
            agentName: at.job.payload.agent?.agent.name ?? null,
            nodeTitle: at.job.payload.node.title,
            run: at.job.payload.attempt,
        });
    }

    /** Whether the job's project saves agents' memories approved at once. */
    private async savesDirectly(at: JobMemoryScope): Promise<boolean> {
        if (at.scope.projectId === null || at.userId === null) return false;
        try {
            const project = await this.deps.projects.get(
                at.userId,
                at.scope.workspaceId,
                at.scope.projectId,
            );
            return project.agentMemories === AgentMemoriesMode.enum.saveDirectly;
        } catch {
            return false;
        }
    }

    private async scopeOf(caller: MemoryCaller): Promise<JobMemoryScope> {
        const job = await jobOfWorker(this.deps.jobs, caller.worker, caller.jobId);
        const chat = job.payload.kind === JobKind.enum.chat ? job.payload.chat : null;
        if (
            (job.payload.kind !== JobKind.enum.agent && chat === null) ||
            job.payload.agent === null
        ) {
            throw new JobNotFound();
        }
        if (job.over) throw new JobOver();
        if (chat !== null) {
            // A chat's agent: its project's memories, as its person.
            const conversation = await this.deps.chats?.getConversation(chat.conversationId);
            return {
                job,
                ticket: null,
                userId: conversation?.userId ?? null,
                scope: {
                    workspaceId: job.workspaceId,
                    projectId: job.payload.project?.id ?? null,
                    repoKeys: (job.payload.project?.repositories ?? []).map(({ key }) => key),
                },
            };
        }
        let ticket = await this.deps.tickets.get(job.workspaceId, job.ticketId);
        // A child run's memories are its top ticket's.
        for (let depth = 0; depth < 10 && ticket !== null && ticket.parent !== null; depth += 1) {
            const parent = await this.deps.tickets.get(job.workspaceId, ticket.parent.ticketId);
            if (parent === null) break;
            ticket = parent;
        }
        const testRunId = job.payload.testRun?.id;
        const testRun =
            ticket === null && testRunId !== undefined
                ? await this.deps.testRuns.get(testRunId)
                : null;
        const repoKeys =
            ticket === null
                ? job.payload.needs.repos
                : [
                      ...ticket.repos,
                      ...ticket.defaultRepos,
                      ...ticket.repositories.map(({ key }) => key),
                  ];
        return {
            job,
            ticket,
            userId: ticket?.createdBy ?? testRun?.createdBy ?? null,
            scope: {
                workspaceId: job.workspaceId,
                projectId: ticket?.projectId ?? job.payload.project?.id ?? null,
                repoKeys: [...new Set(repoKeys)],
            },
        };
    }
}
