import type { Clock, IdGenerator } from '@landed/kernel';
import {
    memoryScopeKey,
    MemoryStatus,
    MemoryUseHow,
    RepositoryKey,
    type JobMemoryEntry,
    type JobMemorySaveInput,
    type MemoryScope,
} from '@landed/contracts';
import { MemoryNameTaken } from '../../domain/library.errors';
import { Memory } from '../../domain/memory/memory.aggregate';
import type {
    MemoryRepository,
    MemoryUseStore,
    NewMemoryUse,
} from '../../domain/ports/memory.repository';

/** Where an agent job works: its workspace, its ticket's project and repositories. */
export interface MemoryJobScope {
    readonly workspaceId: string;
    readonly projectId: string | null;
    readonly repoKeys: readonly string[];
}

/** Who saved a memory: the agent at work on a ticket. */
export interface MemoryJobSource {
    readonly agentName: string;
    readonly nodeTitle: string;
    readonly ticketId: string | null;
    readonly ticketKey: string | null;
    readonly run: number;
}

/** A memory as a job gets it: its entry, its body and how it came to have it. */
export interface JobMemory {
    readonly id: string;
    readonly entry: JobMemoryEntry;
    readonly body: string;
}

/** How many memories `search_memory` answers with. */
const MAX_SEARCH_RESULTS = 10;

/** The scope keys a job sees: the workspace, its project, its repositories. */
function scopeKeysOf(scope: MemoryJobScope): string[] {
    return [
        'workspace',
        ...(scope.projectId === null ? [] : [`project:${scope.projectId}`]),
        ...scope.repoKeys.map((key) => `repository:${key}`),
    ];
}

/** How a memory's scope reads in a prompt: `workspace`, `project`, `repository web`. */
function scopeText(scope: MemoryScope): string {
    return scope.kind === 'repository' ? `repository ${scope.repositoryKey}` : scope.kind;
}

/** The most specific scope first: a repository's, then the project's, then the workspace's. */
const SCOPE_RANK: Record<MemoryScope['kind'], number> = {
    repository: 0,
    project: 1,
    workspace: 2,
};

function jobMemoryOf(memory: Memory): JobMemory {
    const settings = memory.settings;
    return {
        id: memory.id,
        entry: {
            name: settings.name,
            description: settings.description,
            scope: scopeText(settings.scope),
        },
        body: settings.body,
    };
}

/**
 * Memory for the run context's agent jobs, which the worker asks for with its token (no
 * person, so no member check): the approved memories in a job's scope, the pinned ones in
 * full, reading and searching them, saving one, and recording which job had which.
 */
export class AgentMemories {
    constructor(
        private readonly deps: {
            memories: MemoryRepository;
            uses: MemoryUseStore;
            ids: IdGenerator;
            clock: Clock;
        },
    ) {}

    /**
     * What a job starts with: every approved memory in its scope (name and description), and
     * those pinned on its ticket or always read by its block in full — approved or drafts, not
     * outdated ones.
     */
    async contextOf(
        scope: MemoryJobScope,
        pins: { ticketId: string | null; alwaysReads: readonly string[] },
    ): Promise<{
        index: JobMemory[];
        pinned: (JobMemory & { how: 'pinned' | 'alwaysReads' })[];
    }> {
        const [inScope, all, ticketPins] = await Promise.all([
            this.deps.memories.listInScopes(scope.workspaceId, scopeKeysOf(scope), [
                MemoryStatus.enum.approved,
            ]),
            this.deps.memories.listByWorkspace(scope.workspaceId),
            pins.ticketId === null
                ? Promise.resolve([] as string[])
                : this.deps.uses.pinsOf(scope.workspaceId, pins.ticketId),
        ]);
        const byId = new Map(all.map((memory) => [memory.id, memory]));
        const pinned: (JobMemory & { how: 'pinned' | 'alwaysReads' })[] = [];
        const seen = new Set<string>();
        const pin = (id: string, how: 'pinned' | 'alwaysReads') => {
            const memory = byId.get(id);
            if (memory === undefined || seen.has(id)) return;
            if (memory.status === MemoryStatus.enum.outdated) return;
            seen.add(id);
            pinned.push({ ...jobMemoryOf(memory), how });
        };
        ticketPins.forEach((id) => pin(id, MemoryUseHow.enum.pinned));
        pins.alwaysReads.forEach((id) => pin(id, MemoryUseHow.enum.alwaysReads));
        return { index: inScope.map(jobMemoryOf), pinned };
    }

    /** The approved memory in the job's scope with this name, the most specific scope first. */
    async read(scope: MemoryJobScope, name: string): Promise<JobMemory | null> {
        const wanted = name.trim().toLowerCase();
        const found = (
            await this.deps.memories.listInScopes(scope.workspaceId, scopeKeysOf(scope), [
                MemoryStatus.enum.approved,
            ])
        )
            .filter((memory) => memory.settings.name === wanted)
            .sort((a, b) => SCOPE_RANK[a.settings.scope.kind] - SCOPE_RANK[b.settings.scope.kind]);
        const memory = found[0];
        return memory === undefined ? null : jobMemoryOf(memory);
    }

    /** The approved memories in the job's scope that have every word of the query. */
    async search(scope: MemoryJobScope, query: string): Promise<JobMemory[]> {
        const found = await this.deps.memories.search(
            scope.workspaceId,
            scopeKeysOf(scope),
            query,
            MAX_SEARCH_RESULTS,
        );
        return found.map(jobMemoryOf);
    }

    /**
     * Saves what an agent found out as a memory: a draft, or approved when its project saves
     * directly. Its scope is `scope` (`workspace`, `project`, `repository:<key>` of one of the
     * job's repositories), else the project (the workspace without one). Answers with the
     * memory, or why it was not saved.
     */
    async save(
        scope: MemoryJobScope,
        input: JobMemorySaveInput,
        source: MemoryJobSource,
        approved: boolean,
    ): Promise<{ memory: JobMemory; status: MemoryStatus } | { error: string }> {
        const target = this.targetScope(scope, input.scope);
        if ('error' in target) return target;
        const memory = Memory.create({
            id: this.deps.ids.next(),
            workspaceId: scope.workspaceId,
            settings: {
                name: input.name,
                description: input.description,
                body: input.body,
                scope: target.scope,
            },
            status: approved ? MemoryStatus.enum.approved : MemoryStatus.enum.draft,
            source: {
                personId: null,
                personName: null,
                agentName: source.agentName,
                nodeTitle: source.nodeTitle,
                ticketId: source.ticketId,
                ticketKey: source.ticketKey,
                projectId: scope.projectId,
                run: source.run,
            },
            by: null,
            clock: this.deps.clock,
        });
        try {
            await this.deps.memories.add(memory);
        } catch (error) {
            if (error instanceof MemoryNameTaken) {
                return {
                    error: `A memory named "${input.name}" already exists in ${memoryScopeKey(target.scope)}. Read it with read_memory; save under another name if yours is about something else.`,
                };
            }
            throw error;
        }
        return { memory: jobMemoryOf(memory), status: memory.status };
    }

    /** Records that a job had a memory. */
    async recordUse(use: Omit<NewMemoryUse, 'at'>): Promise<void> {
        await this.deps.uses.record({ ...use, at: this.deps.clock.now() });
    }

    private targetScope(
        scope: MemoryJobScope,
        given: string | null,
    ): { scope: MemoryScope } | { error: string } {
        const text = (given ?? '').trim();
        if (text === '' || text === 'project') {
            return scope.projectId === null
                ? { scope: { kind: 'workspace' } }
                : { scope: { kind: 'project', projectId: scope.projectId } };
        }
        if (text === 'workspace') return { scope: { kind: 'workspace' } };
        const repo = text.match(/^repository[: ](.+)$/);
        const key = repo?.[1]?.trim() ?? '';
        if (repo !== null && RepositoryKey.safeParse(key).success && scope.repoKeys.includes(key)) {
            return { scope: { kind: 'repository', repositoryKey: key } };
        }
        return {
            error: `Unknown scope "${text}": use workspace, project${scope.repoKeys.length > 0 ? `, or ${scope.repoKeys.map((k) => `repository:${k}`).join(', ')}` : ''}.`,
        };
    }
}
