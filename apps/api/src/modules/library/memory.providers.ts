import type { Provider } from '@nestjs/common';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Clock, IdGenerator } from '@landed/kernel';
import {
    AgentMemories,
    CreateMemory,
    DeleteMemory,
    DrizzleMemoryRepository,
    DrizzleMemoryUseStore,
    GetMemory,
    GetTicketMemory,
    LIBRARY_PEOPLE,
    LIBRARY_WORKSPACES,
    ListMemories,
    ListMemoryUses,
    MEMORY_REPOSITORY,
    MEMORY_USES,
    PinTicketMemories,
    SetMemoryStatus,
    UpdateMemory,
    type MemoryRepository,
    type MemoryUseStore,
    type People,
    type Workspaces,
} from '@landed/library';
import { CLOCK, DATABASE, IDS } from '../../common/tokens';

const READ = [MEMORY_REPOSITORY, MEMORY_USES, LIBRARY_WORKSPACES];
type Read = [MemoryRepository, MemoryUseStore, Workspaces];
const read = (...[memories, uses, workspaces]: Read) => ({ memories, uses, workspaces });

/** The library's memory: its stores, the members' use cases and the worker's `AgentMemories`. */
export const MEMORY_PROVIDERS: Provider[] = [
    {
        provide: MEMORY_REPOSITORY,
        inject: [DATABASE],
        useFactory: (db: NodePgDatabase) => new DrizzleMemoryRepository(db),
    },
    {
        provide: MEMORY_USES,
        inject: [DATABASE],
        useFactory: (db: NodePgDatabase) => new DrizzleMemoryUseStore(db),
    },
    {
        provide: ListMemories,
        inject: READ,
        useFactory: (...deps: Read) => new ListMemories(read(...deps)),
    },
    {
        provide: GetMemory,
        inject: READ,
        useFactory: (...deps: Read) => new GetMemory(read(...deps)),
    },
    {
        provide: ListMemoryUses,
        inject: READ,
        useFactory: (...deps: Read) => new ListMemoryUses(read(...deps)),
    },
    {
        provide: GetTicketMemory,
        inject: READ,
        useFactory: (...deps: Read) => new GetTicketMemory(read(...deps)),
    },
    {
        provide: DeleteMemory,
        inject: READ,
        useFactory: (...deps: Read) => new DeleteMemory(read(...deps)),
    },
    {
        provide: PinTicketMemories,
        inject: [...READ, CLOCK],
        useFactory: (...[memories, uses, workspaces, clock]: [...Read, Clock]) =>
            new PinTicketMemories({ ...read(memories, uses, workspaces), clock }),
    },
    {
        provide: CreateMemory,
        inject: [...READ, CLOCK, IDS, LIBRARY_PEOPLE],
        useFactory: (
            ...[memories, uses, workspaces, clock, ids, people]: [
                ...Read,
                Clock,
                IdGenerator,
                People,
            ]
        ) => new CreateMemory({ ...read(memories, uses, workspaces), clock, ids, people }),
    },
    {
        provide: UpdateMemory,
        inject: [...READ, CLOCK, LIBRARY_PEOPLE],
        useFactory: (...[memories, uses, workspaces, clock, people]: [...Read, Clock, People]) =>
            new UpdateMemory({ ...read(memories, uses, workspaces), clock, people }),
    },
    {
        provide: SetMemoryStatus,
        inject: [...READ, CLOCK, LIBRARY_PEOPLE],
        useFactory: (...[memories, uses, workspaces, clock, people]: [...Read, Clock, People]) =>
            new SetMemoryStatus({ ...read(memories, uses, workspaces), clock, people }),
    },
    {
        provide: AgentMemories,
        inject: [MEMORY_REPOSITORY, MEMORY_USES, IDS, CLOCK],
        useFactory: (
            memories: MemoryRepository,
            uses: MemoryUseStore,
            ids: IdGenerator,
            clock: Clock,
        ) => new AgentMemories({ memories, uses, ids, clock }),
    },
];
