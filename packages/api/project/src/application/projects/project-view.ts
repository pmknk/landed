import type { Project as ProjectView } from '@landed/contracts';
import type { Project } from '../../domain/project/project.aggregate';

/** The project as the web app reads it. */
export function viewOf(project: Project): ProjectView {
    return {
        ...project.settings,
        id: project.id,
        version: project.version,
        createdAt: project.createdAt.toISOString(),
        updatedAt: project.updatedAt.toISOString(),
    };
}
