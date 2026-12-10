// Files a person picks in the browser, read as text there: nothing is uploaded until a skill is
// saved.

/** A file read as text, at its path inside the chosen folder. */
export interface TextFile {
    readonly path: string;
    readonly content: string;
}

/** The files that were read, and the paths of the ones left out as not text. */
export interface ReadFiles {
    readonly files: TextFile[];
    readonly skipped: string[];
}

/** Larger files are left out: a skill's file holds at most this many characters. */
const MAX_TEXT_BYTES = 100_000;

/** Whether the text looks binary: a NUL character, which text files do not have. */
const looksBinary = (text: string) => text.includes('\u0000');

/** A path starts with a dot segment, e.g. `.DS_Store` or `.git/…`: left out silently. */
const isHidden = (path: string) => path.split('/').some((part) => part.startsWith('.'));

/**
 * Reads each file as text, at `pathOf(file)`; hidden files are dropped, and binary or too
 * large ones are listed in `skipped`.
 */
export async function readTextFiles(
    picked: Iterable<File>,
    pathOf: (file: File) => string,
): Promise<ReadFiles> {
    const files: TextFile[] = [];
    const skipped: string[] = [];
    for (const file of picked) {
        const path = pathOf(file);
        if (path === '' || isHidden(path)) continue;
        if (file.size > MAX_TEXT_BYTES) {
            skipped.push(path);
            continue;
        }
        const content = await file.text();
        if (looksBinary(content)) skipped.push(path);
        else files.push({ path, content });
    }
    // SKILL.md first, then the rest by path.
    files.sort((a, b) =>
        a.path === 'SKILL.md' ? -1 : b.path === 'SKILL.md' ? 1 : a.path.localeCompare(b.path),
    );
    return { files, skipped };
}

/** The file's path below the folder the person chose: its relative path without its first part. */
export function pathInFolder(file: File): string {
    return file.webkitRelativePath.split('/').slice(1).join('/');
}

/** The name of the folder the person chose, from any of its files. */
export function chosenFolderName(file: File): string {
    return file.webkitRelativePath.split('/')[0] ?? '';
}

/** A size in KB with one decimal, as the file lists show it; never below 0.1. */
export function kilobytes(text: string): string {
    return Math.max(0.1, new TextEncoder().encode(text).length / 1024).toFixed(1);
}
