import type { Clock, IdGenerator } from '@landed/kernel';
import type { CreateProjectInput, Project as ProjectView } from '@landed/contracts';
import type { ProjectRepository } from '../../domain/ports/project.repository';
import type { Workers } from '../../domain/ports/workers';
import type { Workspaces } from '../../domain/ports/workspaces';
import { Project } from '../../domain/project/project.aggregate';
import { assertEditor } from '../access/project-access';
import { assertWorkerOfWorkspace } from './project-lookup';
import { viewOf } from './project-view';

/**
 * An Owner or an Admin adds a project: its repositories on one of the workspace's workers. A
 * worker the workspace does not have is refused with `UnknownWorker`; a key another project
 * has with `ProjectKeyTaken` (by the repository). The folders themselves are checked on the
 * worker when tickets run.
 */
export class CreateProject {
    constructor(
        private readonly deps: {
            projects: ProjectRepository;
            workers: Workers;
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
        const workerIds = await assertWorkerOfWorkspace(this.deps.workers, {
            ...input,
            workerId: input.project.workerId,
        });
        const project = Project.create({
            id: this.deps.ids.next(),
            workspaceId: input.workspaceId,
            settings: input.project,
            clock: this.deps.clock,
        });
        await this.deps.projects.add(project);
        return viewOf(project, workerIds);
    }
}
