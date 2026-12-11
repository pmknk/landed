import type { Project } from '@landed/contracts';
import { NAVIGATION_TILE_CLASS } from '@landed/web-shell';
import { projectInitial, projectTone } from '../model/project-tile';

export interface ProjectTileProps {
    readonly project: Pick<Project, 'name' | 'key'>;
    /** `sm` 18px in table rows, `md` 40px in lists, `lg` 48px in the project's header. */
    readonly size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASS = {
    sm: 'size-[18px] rounded-[5px] text-[10px]',
    md: 'size-10 rounded-[10px] text-[1.0625rem]',
    lg: 'size-12 rounded-[10px] text-[1.25rem]',
} as const;

/** The project's initial on a tile coloured by its key, as in the navigation. Decorative. */
export function ProjectTile({ project, size = 'md' }: ProjectTileProps) {
    return (
        <span
            aria-hidden="true"
            className={`inline-flex shrink-0 items-center justify-center font-mono leading-none font-bold ${
                SIZE_CLASS[size]
            } ${NAVIGATION_TILE_CLASS[projectTone(project.key)]}`}
        >
            {projectInitial(project.name)}
        </span>
    );
}
