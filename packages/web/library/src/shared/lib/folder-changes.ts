import type { SkillFile } from '@landed/contracts';

/** What a file holds, to compare: its text, or a binary file's checksum. */
type Compared = Pick<SkillFile, 'path' | 'content'> & { readonly blob?: SkillFile['blob'] };

const keyOf = ({ content, blob }: Compared): string =>
    blob ? `blob:${blob.sha256}` : `text:${content}`;

/** How a skill folder's other files differ: paths added, removed and changed. */
export interface FolderChanges {
    readonly added: readonly string[];
    readonly removed: readonly string[];
    readonly changed: readonly string[];
}

/** The files `after` adds, removes and changes against `before`, by path. */
export function folderChanges(
    before: readonly Compared[],
    after: readonly Compared[],
): FolderChanges {
    const old = new Map(before.map((file) => [file.path, keyOf(file)]));
    const next = new Map(after.map((file) => [file.path, keyOf(file)]));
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
