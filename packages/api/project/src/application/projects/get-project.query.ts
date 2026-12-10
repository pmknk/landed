import type { Project } from '@landed/contracts';
import type { ProjectRepository } from '../../domain/ports/project.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertMember } from '../access/project-access';
import { projectOf } from './project-lookup';
import { viewOf } from './project-view';

/** One project of a workspace, for any of its members. */
export class GetProject {
    constructor(
        private readonly deps: {
            projects: ProjectRepository;
            workspaces: Workspaces;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        projectId: string;
    }): Promise<Project> {
        await assertMember(this.deps.workspaces, input);
        const project = await projectOf(this.deps.projects, input);
        return viewOf(project);
    }
}
