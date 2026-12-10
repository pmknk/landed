import type { ProjectRepository } from '../../domain/ports/project.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor } from '../access/project-access';
import { projectOf } from './project-lookup';

/**
 * An Owner or an Admin removes a project from the workspace. Its folders on the worker are left
 * as they are.
 */
export class DeleteProject {
    constructor(private readonly deps: { projects: ProjectRepository; workspaces: Workspaces }) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        projectId: string;
    }): Promise<void> {
        await assertEditor(this.deps.workspaces, input);
        const project = await projectOf(this.deps.projects, input);
        await this.deps.projects.delete(project);
    }
}
