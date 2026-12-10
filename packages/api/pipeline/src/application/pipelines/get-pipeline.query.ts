import type { Pipeline } from '@landed/contracts';
import type { PipelineRepository } from '../../domain/ports/pipeline.repository';
import type { Projects } from '../../domain/ports/projects';
import { assertReader } from '../access/pipeline-access';
import { viewOf } from './pipeline-view';

/** A project's pipeline, for any member of its workspace; version 0 while none is saved. */
export class GetPipeline {
    constructor(private readonly deps: { pipelines: PipelineRepository; projects: Projects }) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        projectId: string;
    }): Promise<Pipeline> {
        await assertReader(this.deps.projects, input);
        const pipeline = await this.deps.pipelines.get(input.workspaceId, input.projectId);
        return viewOf(input.projectId, pipeline);
    }
}
