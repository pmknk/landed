import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
    CreateMemoryInput,
    Memory,
    TicketMemory,
    type MemoryStatus,
    type UpdateMemoryInput,
} from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import {
    MEMORY_QUERY_ROOT,
    memoriesPath,
    memoryPath,
    memoryQueries,
    ticketMemoryPath,
} from './memory.queries';

/** Every write of a memory, each refreshing the memory queries once it is done. */
export function useMemoryMutations(workspaceId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    const refresh = (saved?: Memory) => {
        if (saved) {
            queryClient.setQueryData(
                memoryQueries.detail(api, workspaceId, saved.id).queryKey,
                saved,
            );
        }
        void queryClient.invalidateQueries({ queryKey: MEMORY_QUERY_ROOT });
    };
    const create = useMutation({
        mutationFn: (input: CreateMemoryInput) =>
            api.post(memoriesPath(workspaceId), input, Memory),
        onSuccess: refresh,
    });
    const update = useMutation({
        mutationFn: ({ id, input }: { readonly id: string; readonly input: UpdateMemoryInput }) =>
            api.put(memoryPath(workspaceId, id), input, Memory),
        onSuccess: refresh,
    });
    const setStatus = useMutation({
        mutationFn: ({
            memory,
            status,
        }: {
            readonly memory: Memory;
            readonly status: MemoryStatus;
        }) =>
            api.post(
                `${memoryPath(workspaceId, memory.id)}/status`,
                { status, version: memory.version },
                Memory,
            ),
        onSuccess: refresh,
    });
    const remove = useMutation({
        mutationFn: (memoryId: string) => api.delete(memoryPath(workspaceId, memoryId)),
        onSuccess: () => refresh(),
    });
    const pin = useMutation({
        mutationFn: ({
            ticketId,
            memoryIds,
        }: {
            readonly ticketId: string;
            readonly memoryIds: readonly string[];
        }) =>
            api.put(
                `${ticketMemoryPath(workspaceId, ticketId)}/pins`,
                { memoryIds: [...memoryIds] },
                TicketMemory,
            ),
        onSuccess: () => refresh(),
    });
    return { create, update, setStatus, remove, pin };
}
