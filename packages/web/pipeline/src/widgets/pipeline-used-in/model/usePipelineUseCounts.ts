import { useQuery } from '@tanstack/react-query';
import { PipelineUseKind } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { useMemo } from 'react';
import { pipelineQueries } from '../../../entities/pipeline';

export interface PipelineUseCounts {
    /** How many pipeline blocks run the agent; undefined until the uses are read. */
    readonly stepsOfAgent: (agentId: string) => number | undefined;
    /** How many projects' pipelines use the block, on the map or as a tool. */
    readonly pipelinesOfBlock: (blockId: string) => number | undefined;
}

/** The library's counts of where its agents and blocks are used, from the pipelines' uses. */
export function usePipelineUseCounts(workspaceId: string): PipelineUseCounts {
    const api = useApiClient();
    const uses = useQuery(pipelineQueries.uses(api, workspaceId));
    return useMemo((): PipelineUseCounts => {
        const list = uses.data?.uses;
        if (list === undefined) {
            return { stepsOfAgent: () => undefined, pipelinesOfBlock: () => undefined };
        }
        return {
            stepsOfAgent: (agentId) =>
                list.filter(
                    ({ kind, itemId }) => kind === PipelineUseKind.enum.agent && itemId === agentId,
                ).length,
            pipelinesOfBlock: (blockId) =>
                new Set(
                    list
                        .filter(
                            ({ kind, itemId }) =>
                                kind !== PipelineUseKind.enum.agent && itemId === blockId,
                        )
                        .map(({ projectId }) => projectId),
                ).size,
        };
    }, [uses.data]);
}
