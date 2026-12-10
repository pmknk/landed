import type { ProjectList } from '@landed/contracts';
import type { ProjectRepository } from '../../domain/ports/project.repository';
import type { Workers } from '../../domain/ports/workers';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertMember } from '../access/project-access';
import { viewOf } from './project-view';

/** A workspace's projects, by name, for any of its members. */
export class ListProjects {
    constructor(
        private readonly deps: {
            projects: ProjectRepository;
            workers: Workers;
            workspaces: Workspaces;
        },
    ) {}

    async execute(input: { userId: string; workspaceId: string }): Promise<ProjectList> {
        await assertMember(this.deps.workspaces, input);
        const [projects, workerIds] = await Promise.all([
            this.deps.projects.listByWorkspace(input.workspaceId),
            this.deps.workers.idsOf(input.userId, input.workspaceId),
        ]);
        return { projects: projects.map((project) => viewOf(project, workerIds)) };
    }
}
