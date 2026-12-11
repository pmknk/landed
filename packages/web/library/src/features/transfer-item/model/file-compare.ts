import type { ItemFile } from '@landed/contracts';

/** Whether two files hold the same: text, or a binary file's checksum, and the executable bit. */
export const sameFile = (a: ItemFile, b: ItemFile): boolean =>
    a.executable === b.executable &&
    (a.blob === null || b.blob === null
        ? a.blob === b.blob && a.content === b.content
        : a.blob.sha256 === b.blob.sha256);

/** One path across two or more copies of an item: each copy's file there, or none. */
export interface ComparedPath {
    readonly path: string;
    /** By copy, in the order given; undefined where that copy has no such file. */
    readonly files: readonly (ItemFile | undefined)[];
    /** Every copy has it and all are the same. */
    readonly same: boolean;
}

/** Every path any copy has, SKILL.md first and then by path, with each copy's file. */
export function comparePaths(copies: readonly (readonly ItemFile[])[]): ComparedPath[] {
    const paths = [...new Set(copies.flatMap((files) => files.map(({ path }) => path)))].sort(
        (a, b) => (a === 'SKILL.md' ? -1 : b === 'SKILL.md' ? 1 : a.localeCompare(b)),
    );
    return paths.map((path) => {
        const files = copies.map((list) => list.find((file) => file.path === path));
        const [first] = files;
        return {
            path,
            files,
            same:
                first !== undefined &&
                files.every((file) => file !== undefined && sameFile(first, file)),
        };
    });
}

/** `scripts/lint.sh` kept under another name: `scripts/lint.<suffix>.sh`. */
export function renamedPath(path: string, suffix: string): string {
    const slash = path.lastIndexOf('/');
    const dot = path.lastIndexOf('.');
    const safe = suffix.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'copy';
    if (dot > slash + 1) return `${path.slice(0, dot)}.${safe}${path.slice(dot)}`;
    return `${path}.${safe}`;
}

/** What a merge keeps of one path: one copy's file, every copy's (renamed), or nothing. */
export type PathChoice =
    | { readonly kind: 'side'; readonly side: number }
    | { readonly kind: 'all' }
    | { readonly kind: 'skip' };

/**
 * The merged folder: each path as chosen. "Keep all" keeps the first copy's file at its path
 * and every other copy's under a name with that copy's suffix. SKILL.md is never skipped.
 */
export function mergedFiles(
    compared: readonly ComparedPath[],
    choices: ReadonlyMap<string, PathChoice>,
    suffixes: readonly string[],
): ItemFile[] {
    const out: ItemFile[] = [];
    for (const { path, files } of compared) {
        const choice = choices.get(path) ?? defaultChoice(files);
        if (choice.kind === 'skip') continue;
        if (choice.kind === 'side') {
            const file = files[choice.side];
            if (file !== undefined) out.push(file);
            continue;
        }
        let first = true;
        files.forEach((file, side) => {
            if (file === undefined) return;
            out.push(first ? file : { ...file, path: renamedPath(path, suffixes[side] ?? '') });
            first = false;
        });
    }
    return out;
}

/** The first copy that has the path. */
export function defaultChoice(files: readonly (ItemFile | undefined)[]): PathChoice {
    const side = files.findIndex((file) => file !== undefined);
    return { kind: 'side', side: Math.max(0, side) };
}
