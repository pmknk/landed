import type { Clock, IdGenerator } from '@landed/kernel';
import {
    DEFAULT_PIPELINE_NAME,
    MAX_PROJECT_PIPELINES,
    PipelineId,
    type CreatePipelineInput,
    type Pipeline as PipelineView,
    type PipelineList,
    type SavePickRulesInput,
    type UpdatePipelineInput,
} from '@landed/contracts';
import {
    ConcurrencyError,
    PipelineInUse,
    PipelineIsDefault,
    PipelineNotFound,
    TooManyPipelines,
    UnknownPickPipeline,
} from '../../domain/pipeline.errors';
import { Pipeline } from '../../domain/pipeline/pipeline.aggregate';
import type {
    PickRuleRepository,
    PipelineRepository,
    PipelineTickets,
} from '../../domain/ports/pipeline.repository';
import type { Projects } from '../../domain/ports/projects';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor, assertReader } from '../access/pipeline-access';
import { viewOf } from './pipeline-view';

/** Which project, and who asks. */
interface ProjectInput {
    readonly userId: string;
    readonly workspaceId: string;
    readonly projectId: string;
}

/** Which pipeline of which project, and who asks. */
interface PipelineInput extends ProjectInput {
    readonly pipelineId: string;
}

/**
 * The project's pipelines, the default first. A project that has none yet (made before it
 * had any, or new) gets its default one here: "Feature", with the project's id and no map.
 */
export async function pipelinesOf(
    deps: { pipelines: PipelineRepository; clock: Clock },
    workspaceId: string,
    projectId: string,
): Promise<Pipeline[]> {
    const listed = await deps.pipelines.listByProject(workspaceId, projectId);
    if (listed.length > 0) return listed;
    const first = Pipeline.create({
        id: projectId,
        projectId,
        workspaceId,
        details: { name: DEFAULT_PIPELINE_NAME, description: '', color: 'blue' },
        isDefault: true,
        graph: null,
        clock: deps.clock,
    });
    try {
        await deps.pipelines.add(first);
    } catch (error) {
        // Another request made it first.
        if (!(error instanceof ConcurrencyError)) throw error;
    }
    return deps.pipelines.listByProject(workspaceId, projectId);
}

/** The project's pipeline with this id, or its default one when the id is null. */
export async function pipelineOf(
    deps: { pipelines: PipelineRepository; clock: Clock },
    input: { workspaceId: string; projectId: string; pipelineId: string | null },
): Promise<Pipeline> {
    if (input.pipelineId === null) {
        const all = await pipelinesOf(deps, input.workspaceId, input.projectId);
        const found = all.find(({ isDefault }) => isDefault) ?? all[0];
        if (found === undefined) throw new PipelineNotFound();
        return found;
    }
    // An id that is no uuid names no pipeline (and must not reach Postgres's uuid column).
    if (!PipelineId.safeParse(input.pipelineId).success) throw new PipelineNotFound();
    const found = await deps.pipelines.get(input.workspaceId, input.projectId, input.pipelineId);
    if (found === null) throw new PipelineNotFound();
    return found;
}

/** What reading pipelines needs. */
interface ReadDeps {
    readonly pipelines: PipelineRepository;
    readonly pickRules: PickRuleRepository;
    readonly projects: Projects;
    readonly clock: Clock;
}

/** What changing pipelines needs. */
interface EditDeps extends ReadDeps {
    readonly workspaces: Workspaces;
}

/** The project's pipelines and pick rules, as the web app reads them. */
async function listOf(deps: ReadDeps, input: ProjectInput): Promise<PipelineList> {
    const [all, rules] = await Promise.all([
        pipelinesOf(deps, input.workspaceId, input.projectId),
        deps.pickRules.get(input.workspaceId, input.projectId),
    ]);
    return { pipelines: all.map(viewOf), rules: [...rules.rules], rulesVersion: rules.version };
}

/** Any member of the workspace lists a project's pipelines and its pick rules. */
export class ListPipelines {
    constructor(private readonly deps: ReadDeps) {}

    async execute(input: ProjectInput): Promise<PipelineList> {
        await assertReader(this.deps.projects, input);
        return listOf(this.deps, input);
    }
}

/**
 * One of a project's pipelines (its default when `pipelineId` is null), for any member of its
 * workspace; `PipelineNotFound` for one it does not have.
 */
export class GetPipeline {
    constructor(private readonly deps: ReadDeps) {}

    async execute(
        input: ProjectInput & { readonly pipelineId?: string | null },
    ): Promise<PipelineView> {
        await assertReader(this.deps.projects, input);
        return viewOf(
            await pipelineOf(this.deps, { ...input, pipelineId: input.pipelineId ?? null }),
        );
    }
}

/**
 * An Owner or an Admin makes a new pipeline in a project: an empty one (only When), or one that
 * starts with a copy of another one's map. It is not the default. A project may have
 * `MAX_PROJECT_PIPELINES` (`TooManyPipelines`).
 */
export class CreatePipeline {
    constructor(private readonly deps: EditDeps & { ids: IdGenerator }) {}

    async execute(input: ProjectInput & { pipeline: CreatePipelineInput }): Promise<PipelineView> {
        await assertEditor(this.deps, input);
        const all = await pipelinesOf(this.deps, input.workspaceId, input.projectId);
        if (all.length >= MAX_PROJECT_PIPELINES) throw new TooManyPipelines();
        const { copyOf, ...details } = input.pipeline;
        const source = copyOf === null ? null : all.find(({ id }) => id === copyOf);
        if (source === undefined) throw new PipelineNotFound();
        const pipeline = Pipeline.create({
            id: this.deps.ids.next(),
            projectId: input.projectId,
            workspaceId: input.workspaceId,
            details,
            isDefault: false,
            graph: source?.graph ?? null,
            clock: this.deps.clock,
        });
        await this.deps.pipelines.add(pipeline);
        return viewOf(pipeline);
    }
}

/** An Owner or an Admin renames a pipeline, or changes its description or colour. */
export class UpdatePipeline {
    constructor(private readonly deps: EditDeps) {}

    async execute(input: PipelineInput & { details: UpdatePipelineInput }): Promise<PipelineView> {
        await assertEditor(this.deps, input);
        const pipeline = await pipelineOf(this.deps, input);
        pipeline.describe(input.details, this.deps.clock);
        await this.deps.pipelines.save(pipeline, pipeline.version);
        return viewOf(pipeline);
    }
}

/** An Owner or an Admin makes a pipeline the project's default; the old one stops being it. */
export class SetDefaultPipeline {
    constructor(private readonly deps: EditDeps) {}

    async execute(input: PipelineInput): Promise<PipelineList> {
        await assertEditor(this.deps, input);
        const pipeline = await pipelineOf(this.deps, input);
        if (!pipeline.isDefault) await this.deps.pipelines.setDefault(pipeline);
        return listOf(this.deps, input);
    }
}

/**
 * An Owner or an Admin deletes a pipeline: never the default (`PipelineIsDefault`), nor one a
 * ticket is running on (`PipelineInUse`). The pick rules that named it go with it; tickets that
 * ran on it keep the map they ran.
 */
export class DeletePipeline {
    constructor(private readonly deps: EditDeps & { tickets: PipelineTickets }) {}

    async execute(input: PipelineInput): Promise<void> {
        await assertEditor(this.deps, input);
        const pipeline = await pipelineOf(this.deps, input);
        if (pipeline.isDefault) throw new PipelineIsDefault();
        if (await this.deps.tickets.isRunning(input.workspaceId, input.projectId, pipeline.id)) {
            throw new PipelineInUse();
        }
        await this.deps.pipelines.delete(pipeline);
        const rules = await this.deps.pickRules.get(input.workspaceId, input.projectId);
        const kept = rules.rules.filter(({ pipelineId }) => pipelineId !== pipeline.id);
        if (kept.length !== rules.rules.length) {
            await this.deps.pickRules.save(
                input.workspaceId,
                input.projectId,
                kept,
                rules.version,
                this.deps.clock.now(),
            );
        }
    }
}

/**
 * An Owner or an Admin saves the project's pick rules in order, on the version they edited
 * (`ConcurrencyError` otherwise); a rule that names a pipeline the project does not have is
 * `UnknownPickPipeline`.
 */
export class SavePickRules {
    constructor(private readonly deps: EditDeps) {}

    async execute(input: ProjectInput & { rules: SavePickRulesInput }): Promise<PipelineList> {
        await assertEditor(this.deps, input);
        const all = await pipelinesOf(this.deps, input.workspaceId, input.projectId);
        const ids = new Set(all.map(({ id }) => id));
        if (input.rules.rules.some(({ pipelineId }) => !ids.has(pipelineId))) {
            throw new UnknownPickPipeline();
        }
        await this.deps.pickRules.save(
            input.workspaceId,
            input.projectId,
            input.rules.rules,
            input.rules.version,
            this.deps.clock.now(),
        );
        return listOf(this.deps, input);
    }
}
