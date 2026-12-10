import { useQuery } from '@tanstack/react-query';
import { PipelineUseKind } from '@landed/contracts';
import { projectQueries } from '@landed/web-projects';
import { useApiClient } from '@landed/web-shell';
import { useMemo } from 'react';
import { pipelineQueries } from '../../../entities/pipeline';

/** A project whose main map uses a block. */
export interface ProjectUsing {
    readonly id: string;
    readonly name: string;
}

/**
 * The projects whose main maps put a block on the map (not as a tool), by name; undefined
 * until the uses and the projects are read.
 */
export function useProjectsUsing(
    workspaceId: string,
): (blockId: string) => readonly ProjectUsing[] | undefined {
    const api = useApiClient();
    const uses = useQuery(pipelineQueries.uses(api, workspaceId));
    const projects = useQuery(projectQueries.list(api, workspaceId));
    return useMemo(() => {
        const list = uses.data?.uses;
        const all = projects.data?.projects;
        if (list === undefined || all === undefined) return () => undefined;
        return (blockId: string) => {
            const ids = new Set(
                list
                    .filter(
                        ({ kind, itemId }) =>
                            kind === PipelineUseKind.enum.block && itemId === blockId,
                    )
                    .map(({ projectId }) => projectId),
            );
            return all.filter(({ id }) => ids.has(id)).map(({ id, name }) => ({ id, name }));
        };
    }, [uses.data, projects.data]);
}
