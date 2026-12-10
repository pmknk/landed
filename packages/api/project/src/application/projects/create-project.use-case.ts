import type { Clock, IdGenerator } from '@landed/kernel';
import type { CreateProjectInput, Project as ProjectView } from '@landed/contracts';
import type { ProjectRepository } from '../../domain/ports/project.repository';
import type { RepositoryStore } from '../../domain/ports/repository.store';
import type { Workspaces } from '../../domain/ports/workspaces';
import { Project } from '../../domain/project/project.aggregate';
import { assertEditor } from '../access/project-access';
import { assertRepositoriesOfWorkspace } from './project-lookup';
import { viewOf } from './project-view';

/**
 * An Owner or an Admin adds a project: its name, ticket prefix, description, ticket types and
 * its default repositories, none or more of the workspace's (`UnknownRepository` for one it
 * does not have). A key another project has is refused with `ProjectKeyTaken`.
 */
export class CreateProject {
    constructor(
        private readonly deps: {
            projects: ProjectRepository;
            repositories: RepositoryStore;
            workspaces: Workspaces;
            ids: IdGenerator;
            clock: Clock;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        project: CreateProjectInput;
    }): Promise<ProjectView> {
        await assertEditor(this.deps.workspaces, input);
        await assertRepositoriesOfWorkspace(this.deps.repositories, {
            workspaceId: input.workspaceId,
            repositoryIds: input.project.repositoryIds,
        });
        const project = Project.create({
            id: this.deps.ids.next(),
            workspaceId: input.workspaceId,
            settings: input.project,
            clock: this.deps.clock,
        });
        await this.deps.projects.add(project);
        return viewOf(project);
    }
}
