import {
    PipelineNodeKind,
    PipelineUseKind,
    repositoryUsesOf,
    type PipelineUse,
    type PipelineUseList,
} from '@landed/contracts';
import type { Pipeline } from '../../domain/pipeline/pipeline.aggregate';
import type { PipelineRepository } from '../../domain/ports/pipeline.repository';
import type { Projects } from '../../domain/ports/projects';

/** The uses of agents and blocks in one saved pipeline, in the order of its nodes. */
function usesOf(pipeline: Pipeline): PipelineUse[] {
    const use = (nodeId: string, nodeTitle: string, kind: PipelineUseKind, itemId: string) => ({
        projectId: pipeline.projectId,
        pipelineId: pipeline.id,
        nodeId,
        nodeTitle,
        kind,
        itemId,
    });
    return (pipeline.graph?.nodes ?? []).flatMap((node): PipelineUse[] => {
        if (node.kind === PipelineNodeKind.enum.agent) {
            return [
                ...(node.agentId === null
                    ? []
                    : [use(node.id, node.title, PipelineUseKind.enum.agent, node.agentId)]),
                ...node.extraTools.map((id) =>
                    use(node.id, node.title, PipelineUseKind.enum.tool, id),
                ),
            ];
        }
        if (node.kind === PipelineNodeKind.enum.block && node.blockId !== null) {
            return [use(node.id, node.title, PipelineUseKind.enum.block, node.blockId)];
        }
        return [];
    });
}

/**
 * Which pipeline blocks use which of the workspace's agents and library blocks, for any of its
 * members: the pipeline context answers it, and the web app puts it beside the library's own
 * data. Only the pipelines of projects the workspace still has count.
 */
export class ListPipelineUses {
    constructor(private readonly deps: { pipelines: PipelineRepository; projects: Projects }) {}

    async execute(input: { userId: string; workspaceId: string }): Promise<PipelineUseList> {
        // Throws the project context's not-found answer for a caller outside the workspace.
        const projectIds = await this.deps.projects.idsOf(input.userId, input.workspaceId);
        const pipelines = await this.deps.pipelines.listByWorkspace(input.workspaceId);
        return {
            uses: pipelines.filter(({ projectId }) => projectIds.has(projectId)).flatMap(usesOf),
        };
    }
}

/** One block of a saved pipeline that names a repository, by key. */
export interface PipelineRepositoryUse {
    readonly projectId: string;
    readonly repositoryKey: string;
    readonly nodeId: string;
    readonly nodeTitle: string;
}

/**
 * Which blocks of the workspace's saved pipelines name which repositories, by key: what keeps
 * a repository from being deleted or renamed. Only the pipelines of projects the workspace
 * still has count.
 */
export class ListPipelineRepositoryUses {
    constructor(private readonly deps: { pipelines: PipelineRepository; projects: Projects }) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
    }): Promise<PipelineRepositoryUse[]> {
        const projectIds = await this.deps.projects.idsOf(input.userId, input.workspaceId);
        const pipelines = await this.deps.pipelines.listByWorkspace(input.workspaceId);
        return pipelines
            .filter(({ projectId }) => projectIds.has(projectId))
            .flatMap((pipeline) =>
                (pipeline.graph === null ? [] : repositoryUsesOf(pipeline.graph)).map((use) => ({
                    projectId: pipeline.projectId,
                    ...use,
                })),
            );
    }
}
