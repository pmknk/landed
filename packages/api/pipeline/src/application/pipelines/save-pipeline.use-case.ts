import type { Clock } from '@landed/kernel';
import {
    pipelineProblems,
    type Pipeline as PipelineView,
    type SavePipelineInput,
} from '@landed/contracts';
import { ConcurrencyError, InvalidPipeline } from '../../domain/pipeline.errors';
import type { Library } from '../../domain/ports/library';
import type { PipelineRepository } from '../../domain/ports/pipeline.repository';
import type { Projects } from '../../domain/ports/projects';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor } from '../access/pipeline-access';
import { pipelineOf } from './pipelines.use-cases';
import { viewOf } from './pipeline-view';

/**
 * An Owner or an Admin saves the whole map of one of a project's pipelines (its default when
 * `pipelineId` is null) as its next version. The save names the version that was edited (0 for
 * the first): when the pipeline moved on since, it is refused with `ConcurrencyError`. A map
 * that breaks the rules — one Start, every block reachable, agents and blocks the library has,
 * references to upstream fields, one target per output, a "max" on every wire that goes back,
 * repositories the project has — is refused with `InvalidPipeline`.
 */
export class SavePipeline {
    constructor(
        private readonly deps: {
            pipelines: PipelineRepository;
            projects: Projects;
            workspaces: Workspaces;
            library: Library;
            clock: Clock;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        projectId: string;
        pipelineId: string | null;
        pipeline: SavePipelineInput;
    }): Promise<PipelineView> {
        await assertEditor(this.deps, input);
        const { graph, version } = input.pipeline;
        const stored = await pipelineOf(this.deps, input);
        if (stored.version !== version) throw new ConcurrencyError();
        const [catalog, repositoryKeys] = await Promise.all([
            this.deps.library.catalogOf(input.userId, input.workspaceId),
            this.deps.projects.repositoryKeysOf(input.userId, input.workspaceId, input.projectId),
        ]);
        const problems = pipelineProblems(graph, { ...catalog, repositoryKeys });
        if (problems.length > 0) throw new InvalidPipeline(problems);
        stored.update(graph, this.deps.clock);
        await this.deps.pipelines.save(stored, version);
        return viewOf(stored);
    }
}
