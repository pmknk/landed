import type { Clock } from '@landed/kernel';
import type { Project as ProjectView, UpdateProjectInput } from '@landed/contracts';
import { ConcurrencyError } from '../../domain/project.errors';
import type { ProjectRepository } from '../../domain/ports/project.repository';
import type { RepositoryStore } from '../../domain/ports/repository.store';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor } from '../access/project-access';
import { assertRepositoriesOfWorkspace, projectOf } from './project-lookup';
import { viewOf } from './project-view';

/**
 * An Owner or an Admin saves a project as its next version. The save names the version that
 * was edited: when the project moved on since, it is refused with `ConcurrencyError`. Its key
 * must not be another project's (`ProjectKeyTaken`), its default repositories the workspace's
 * (`UnknownRepository`).
 */
export class UpdateProject {
    constructor(
        private readonly deps: {
            projects: ProjectRepository;
            repositories: RepositoryStore;
            workspaces: Workspaces;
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
        await assertRepositoriesOfWorkspace(this.deps.repositories, {
            workspaceId: input.workspaceId,
            repositoryIds: settings.repositoryIds,
        });
        project.update(settings, this.deps.clock);
        await this.deps.projects.save(project, version);
        return viewOf(project);
    }
}
