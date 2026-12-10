import type { Project } from '@landed/contracts';
import { NAVIGATION_TILE_CLASS } from '@landed/web-shell';
import { projectInitial, projectTone } from '../model/project-tile';

export interface ProjectTileProps {
    readonly project: Pick<Project, 'name' | 'key'>;
    /** `md` 40px in lists, `lg` 48px in the project's header. */
    readonly size?: 'md' | 'lg';
}

/** The project's initial on a tile coloured by its key, as in the navigation. Decorative. */
export function ProjectTile({ project, size = 'md' }: ProjectTileProps) {
    return (
        <span
            aria-hidden="true"
            className={`inline-flex shrink-0 items-center justify-center rounded-[10px] font-mono leading-none font-bold ${
                size === 'lg' ? 'size-12 text-[1.25rem]' : 'size-10 text-[1.0625rem]'
            } ${NAVIGATION_TILE_CLASS[projectTone(project.key)]}`}
        >
            {projectInitial(project.name)}
        </span>
    );
}
