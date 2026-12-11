import { queryOptions } from '@tanstack/react-query';
import { Instruction, InstructionList } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** The segments of the instruction query keys; every one is keyed under `All`. */
const InstructionQueryKey = {
    All: 'instructions',
    List: 'list',
    Detail: 'detail',
} as const;

/** The root of every instruction query key, to invalidate them all at once. */
export const INSTRUCTION_QUERY_ROOT = [InstructionQueryKey.All] as const;

/** `/workspaces/:workspaceId/instructions`. */
export const instructionsPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/instructions`;

/** `/workspaces/:workspaceId/instructions/:instructionId`. */
export const instructionPath = (workspaceId: string, instructionId: string): string =>
    `${instructionsPath(workspaceId)}/${encodeURIComponent(instructionId)}`;

export const instructionQueries = {
    /** `GET /api/workspaces/:workspaceId/instructions`: the workspace's instructions, by name. */
    list: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...INSTRUCTION_QUERY_ROOT, InstructionQueryKey.List, workspaceId],
            queryFn: ({ signal }) =>
                api.get(instructionsPath(workspaceId), InstructionList, { signal }),
        }),
    /** `GET /api/workspaces/:workspaceId/instructions/:instructionId`. */
    detail: (api: ApiClient, workspaceId: string, instructionId: string) =>
        queryOptions({
            queryKey: [
                ...INSTRUCTION_QUERY_ROOT,
                InstructionQueryKey.Detail,
                workspaceId,
                instructionId,
            ],
            queryFn: ({ signal }) =>
                api.get(instructionPath(workspaceId, instructionId), Instruction, { signal }),
        }),
};
