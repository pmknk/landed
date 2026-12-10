import type { Project as ProjectView } from '@landed/contracts';
import type { Project } from '../../domain/project/project.aggregate';

/**
 * The project as the web app reads it. Its worker is null when the workspace no longer has
 * that worker (it was deleted): the project needs a worker before its tickets can run.
 */
export function viewOf(project: Project, workerIds: ReadonlySet<string>): ProjectView {
    const settings = project.settings;
    return {
        ...settings,
        workerId: workerIds.has(settings.workerId) ? settings.workerId : null,
        id: project.id,
        version: project.version,
        createdAt: project.createdAt.toISOString(),
        updatedAt: project.updatedAt.toISOString(),
    };
}
