import type { SkillFile } from '@landed/contracts';

/** How a skill folder's other files differ: paths added, removed and changed. */
export interface FolderChanges {
    readonly added: readonly string[];
    readonly removed: readonly string[];
    readonly changed: readonly string[];
}

/** The files `after` adds, removes and changes against `before`, by path. */
export function folderChanges(
    before: readonly SkillFile[],
    after: readonly SkillFile[],
): FolderChanges {
    const old = new Map(before.map(({ path, content }) => [path, content]));
    const next = new Map(after.map(({ path, content }) => [path, content]));
    return {
        added: [...next.keys()].filter((path) => !old.has(path)),
        removed: [...old.keys()].filter((path) => !next.has(path)),
        changed: [...next.entries()]
            .filter(([path, content]) => old.has(path) && old.get(path) !== content)
            .map(([path]) => path),
    };
}

/** Whether nothing differs. */
export const noFolderChanges = ({ added, removed, changed }: FolderChanges): boolean =>
    added.length + removed.length + changed.length === 0;
