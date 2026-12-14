// The paths of a project's pages, under the workspace's `/projects`.
import { WorkspacePath } from '@landed/web-shell';

/** A project's pages: its tickets (the project's own path), its pipelines and its settings. */
export const ProjectSection = {
    Tickets: 'tickets',
    Pipeline: 'pipelines',
    Tests: 'tests',
    Settings: 'settings',
} as const;
export type ProjectSection = (typeof ProjectSection)[keyof typeof ProjectSection];

/** `/projects/<id>`, its tickets; `/projects/<id>/pipelines` and `/projects/<id>/settings`. */
export function projectPagePath(projectId: string, section: ProjectSection): string {
    const base = `${WorkspacePath.Projects}/${encodeURIComponent(projectId)}`;
    return section === ProjectSection.Tickets ? base : `${base}/${section}`;
}
