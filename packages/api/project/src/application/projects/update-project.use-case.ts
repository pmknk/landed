import type { Clock } from '@landed/kernel';
import type { Project as ProjectView, UpdateProjectInput } from '@landed/contracts';
import { ConcurrencyError, RepositoryInUse } from '../../domain/project.errors';
import type { ProjectRepository } from '../../domain/ports/project.repository';
import type { RepositoryUses } from '../../domain/ports/repository-uses';
import type { Workers } from '../../domain/ports/workers';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor } from '../access/project-access';
import { assertWorkerOfWorkspace, projectOf } from './project-lookup';
import { viewOf } from './project-view';

/**
 * An Owner or an Admin saves a project as its next version. The save names the version that
 * was edited: when the project moved on since, it is refused with `ConcurrencyError`. Its
 * worker must be one of the workspace's (`UnknownWorker`), its key not another project's
 * (`ProjectKeyTaken`). A repository that blocks of the pipeline name may not be removed or
 * renamed (`RepositoryInUse`, with the blocks).
 */
export class UpdateProject {
    constructor(
        private readonly deps: {
            projects: ProjectRepository;
            workers: Workers;
            workspaces: Workspaces;
            repositoryUses: RepositoryUses;
            clock: Clock;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        projectId: string;
        project: UpdateProjectInput;
    }): Promise<ProjectView> {
        await assertEditor(this.deps.workspaces, input);
        const project = await projectOf(this.deps.projects, input);
        const { version, ...settings } = input.project;
        if (project.version !== version) throw new ConcurrencyError();
        const workerIds = await assertWorkerOfWorkspace(this.deps.workers, {
            ...input,
            workerId: settings.workerId,
        });
        const kept = new Set(settings.repositories.map(({ key }) => key));
        const removed = project.settings.repositories.filter(({ key }) => !kept.has(key));
        if (removed.length > 0) {
            const gone = new Set(removed.map(({ key }) => key));
            const uses = (
                await this.deps.repositoryUses.of(input.userId, input.workspaceId, project.id)
            ).filter(({ repositoryKey }) => gone.has(repositoryKey));
            if (uses.length > 0) throw new RepositoryInUse(uses);
        }
        project.update(settings, this.deps.clock);
        await this.deps.projects.save(project, version);
        return viewOf(project, workerIds);
    }
}
