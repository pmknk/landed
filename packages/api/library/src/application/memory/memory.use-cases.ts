import type { Clock, IdGenerator } from '@landed/kernel';
import {
    MemoryId,
    MemoryStatus,
    TicketId,
    type CreateMemoryInput,
    type Memory as MemoryView,
    type MemoryConflict,
    type MemoryList,
    type MemoryUsage,
    type MemoryUseList,
    type PinTicketMemoriesInput,
    type SetMemoryStatusInput,
    type TicketMemory,
    type UpdateMemoryInput,
} from '@landed/contracts';
import { ConcurrencyError, MemoryNotFound } from '../../domain/library.errors';
import { Memory, type MemoryActor } from '../../domain/memory/memory.aggregate';
import type { MemoryRepository, MemoryUseStore } from '../../domain/ports/memory.repository';
import type { People } from '../../domain/ports/people';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor, assertMember } from '../access/library-access';

const NO_USAGE: MemoryUsage = {
    tickets: 0,
    lastTicketId: null,
    lastTicketKey: null,
    lastProjectId: null,
    lastUsedAt: null,
};

/** How many runs a memory's page lists. */
const MAX_USES_LISTED = 20;

/** The memory as the web app reads it. */
export function memoryViewOf(
    memory: Memory,
    usage: MemoryUsage = NO_USAGE,
    conflict: MemoryConflict | null = null,
): MemoryView {
    return {
        ...memory.settings,
        id: memory.id,
        status: memory.status,
        source: memory.source,
        approvedByName: memory.approvedBy?.name ?? null,
        approvedAt: memory.approvedAt?.toISOString() ?? null,
        updatedByName: memory.updatedBy?.name ?? null,
        usage,
        conflict,
        version: memory.version,
        createdAt: memory.createdAt.toISOString(),
        updatedAt: memory.updatedAt.toISOString(),
    };
}

/** Short, common words that say nothing about what a description is about. */
const STOP_WORDS = new Set(
    'the and for with that this from what when how are its not but you your our use used into out before after about which them they then than have has can will only each also'.split(
        ' ',
    ),
);

/** A description's words that carry meaning: three letters or more, no stop words. */
function wordsOf(text: string): Set<string> {
    return new Set(
        text
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter((word) => word.length >= 3 && !STOP_WORDS.has(word)),
    );
}

/** How much two descriptions share: the words in both over the words of the shorter one. */
function overlapOf(a: Set<string>, b: Set<string>): number {
    if (a.size === 0 || b.size === 0) return 0;
    let shared = 0;
    for (const word of a) if (b.has(word)) shared += 1;
    return shared / Math.min(a.size, b.size);
}

/** At least this share of words in common makes a draft "may contradict" an approved memory. */
const SIMILAR_DESCRIPTION = 0.5;

/**
 * The approved memory a draft may contradict: one with its name, else the one whose
 * description shares the most words with its own, when that is at least half of them.
 */
export function conflictOf(draft: Memory, approved: readonly Memory[]): MemoryConflict | null {
    if (draft.status !== MemoryStatus.enum.draft) return null;
    const others = approved.filter(
        (memory) => memory.id !== draft.id && memory.status === MemoryStatus.enum.approved,
    );
    const same = others.find((memory) => memory.settings.name === draft.settings.name);
    if (same !== undefined) return { id: same.id, name: same.settings.name, reason: 'sameName' };
    const words = wordsOf(draft.settings.description);
    let best: { memory: Memory; score: number } | null = null;
    for (const memory of others) {
        const score = overlapOf(words, wordsOf(memory.settings.description));
        if (score >= SIMILAR_DESCRIPTION && (best === null || score > best.score)) {
            best = { memory, score };
        }
    }
    return best === null
        ? null
        : { id: best.memory.id, name: best.memory.settings.name, reason: 'similarDescription' };
}

/** The workspace's memory with this id; throws `MemoryNotFound` when it has none. */
export async function memoryOf(
    memories: MemoryRepository,
    input: { workspaceId: string; memoryId: string },
): Promise<Memory> {
    // Postgres would fail on a malformed id with its own error (22P02).
    if (!MemoryId.safeParse(input.memoryId).success) throw new MemoryNotFound();
    const memory = await memories.get(input.workspaceId, input.memoryId);
    if (memory === null) throw new MemoryNotFound();
    return memory;
}

const notFound = () => new MemoryNotFound();

interface ReadDeps {
    readonly memories: MemoryRepository;
    readonly uses: MemoryUseStore;
    readonly workspaces: Workspaces;
}

interface WriteDeps extends ReadDeps {
    readonly clock: Clock;
    readonly people?: People;
}

/** Who a person is, with their name now. */
async function actorOf(deps: { people?: People }, userId: string): Promise<MemoryActor> {
    return { id: userId, name: (await deps.people?.nameOf(userId)) ?? null };
}

/** Views of memories with their usage, and for drafts the approved memory they may contradict. */
async function viewsOf(deps: ReadDeps, workspaceId: string, list: readonly Memory[]) {
    const [usage, all] = await Promise.all([
        deps.uses.usageByMemory(workspaceId),
        list.some(({ status }) => status === MemoryStatus.enum.draft)
            ? deps.memories.listByWorkspace(workspaceId)
            : Promise.resolve([] as Memory[]),
    ]);
    return list.map((memory) =>
        memoryViewOf(memory, usage.get(memory.id), conflictOf(memory, all)),
    );
}

/** A workspace's memories, by name, with their usage, for any of its members. */
export class ListMemories {
    constructor(private readonly deps: ReadDeps) {}

    async execute(input: { userId: string; workspaceId: string }): Promise<MemoryList> {
        await assertMember(this.deps.workspaces, input, notFound);
        const list = await this.deps.memories.listByWorkspace(input.workspaceId);
        return { memories: await viewsOf(this.deps, input.workspaceId, list) };
    }
}

/** One memory of a workspace, for any of its members. */
export class GetMemory {
    constructor(private readonly deps: ReadDeps) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        memoryId: string;
    }): Promise<MemoryView> {
        await assertMember(this.deps.workspaces, input, notFound);
        const memory = await memoryOf(this.deps.memories, input);
        const [view] = await viewsOf(this.deps, input.workspaceId, [memory]);
        return view ?? memoryViewOf(memory);
    }
}

/**
 * An Owner or an Admin writes a memory: approved (by them) unless they keep it a draft. A name another
 * memory of the scope has is refused with `MemoryNameTaken` (by the repository).
 */
export class CreateMemory {
    constructor(private readonly deps: WriteDeps & { ids: IdGenerator }) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        memory: CreateMemoryInput;
    }): Promise<MemoryView> {
        await assertEditor(this.deps.workspaces, input, notFound);
        const { status, ...settings } = input.memory;
        const by = await actorOf(this.deps, input.userId);
        const memory = Memory.create({
            id: this.deps.ids.next(),
            workspaceId: input.workspaceId,
            settings,
            status,
            source: {
                personId: by.id,
                personName: by.name,
                agentName: null,
                nodeTitle: null,
                ticketId: null,
                ticketKey: null,
                projectId: settings.scope.kind === 'project' ? settings.scope.projectId : null,
                run: null,
            },
            by,
            clock: this.deps.clock,
        });
        await this.deps.memories.add(memory);
        return memoryViewOf(memory);
    }
}

/** An Owner or an Admin saves a memory as its next version; a stale version is refused with `ConcurrencyError`. */
export class UpdateMemory {
    constructor(private readonly deps: WriteDeps) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        memoryId: string;
        memory: UpdateMemoryInput;
    }): Promise<MemoryView> {
        await assertEditor(this.deps.workspaces, input, notFound);
        const memory = await memoryOf(this.deps.memories, input);
        const { version, ...settings } = input.memory;
        if (memory.version !== version) throw new ConcurrencyError();
        memory.update(settings, await actorOf(this.deps, input.userId), this.deps.clock);
        await this.deps.memories.save(memory, version);
        const [view] = await viewsOf(this.deps, input.workspaceId, [memory]);
        return view ?? memoryViewOf(memory);
    }
}

/** An Owner or an Admin approves a draft, marks a memory outdated, or current again. */
export class SetMemoryStatus {
    constructor(private readonly deps: WriteDeps) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        memoryId: string;
        change: SetMemoryStatusInput;
    }): Promise<MemoryView> {
        await assertEditor(this.deps.workspaces, input, notFound);
        const memory = await memoryOf(this.deps.memories, input);
        const { version, status } = input.change;
        if (memory.version !== version) throw new ConcurrencyError();
        memory.setStatus(status, await actorOf(this.deps, input.userId), this.deps.clock);
        await this.deps.memories.save(memory, version);
        const [view] = await viewsOf(this.deps, input.workspaceId, [memory]);
        return view ?? memoryViewOf(memory);
    }
}

/** An Owner or an Admin deletes a memory (a draft they discard, too), with its uses and pins. */
export class DeleteMemory {
    constructor(private readonly deps: ReadDeps) {}

    async execute(input: { userId: string; workspaceId: string; memoryId: string }): Promise<void> {
        await assertEditor(this.deps.workspaces, input, notFound);
        const memory = await memoryOf(this.deps.memories, input);
        await this.deps.memories.delete(memory);
    }
}

/** The runs that had a memory, newest first. */
export class ListMemoryUses {
    constructor(private readonly deps: ReadDeps) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        memoryId: string;
    }): Promise<MemoryUseList> {
        await assertMember(this.deps.workspaces, input, notFound);
        const memory = await memoryOf(this.deps.memories, input);
        return {
            uses: await this.deps.uses.usesOfMemory(input.workspaceId, memory.id, MAX_USES_LISTED),
        };
    }
}

/** A ticket's memories: pinned on it, read by its runs, saved by its agents. */
export class GetTicketMemory {
    constructor(private readonly deps: ReadDeps) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        ticketId: string;
    }): Promise<TicketMemory> {
        await assertMember(this.deps.workspaces, input, notFound);
        if (!TicketId.safeParse(input.ticketId).success) {
            return { pinned: [], read: [], saved: [] };
        }
        const [all, pins, read, usage] = await Promise.all([
            this.deps.memories.listByWorkspace(input.workspaceId),
            this.deps.uses.pinsOf(input.workspaceId, input.ticketId),
            this.deps.uses.usesOfTicket(input.workspaceId, input.ticketId),
            this.deps.uses.usageByMemory(input.workspaceId),
        ]);
        const byId = new Map(all.map((memory) => [memory.id, memory]));
        const view = (memory: Memory) =>
            memoryViewOf(memory, usage.get(memory.id), conflictOf(memory, all));
        return {
            pinned: pins.flatMap((id) => {
                const memory = byId.get(id);
                return memory === undefined ? [] : [view(memory)];
            }),
            read,
            saved: all.filter(({ source }) => source.ticketId === input.ticketId).map(view),
        };
    }
}

/** A member pins memories on a ticket: its agents get them in full. Unknown ids are left out. */
export class PinTicketMemories {
    constructor(private readonly deps: ReadDeps & { clock: Clock }) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        ticketId: string;
        pins: PinTicketMemoriesInput;
    }): Promise<TicketMemory> {
        await assertMember(this.deps.workspaces, input, notFound);
        if (!TicketId.safeParse(input.ticketId).success) throw new MemoryNotFound();
        const known = new Set(
            (await this.deps.memories.listByWorkspace(input.workspaceId)).map(({ id }) => id),
        );
        const ids = [...new Set(input.pins.memoryIds)].filter((id) => known.has(id));
        await this.deps.uses.setPins(input.workspaceId, input.ticketId, ids, this.deps.clock.now());
        return new GetTicketMemory(this.deps).execute(input);
    }
}
