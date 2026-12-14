import { chmod, cp, lstat, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import {
    MAX_SCAN_BINARY_BYTES,
    MAX_SCAN_SKILL_BYTES,
    MAX_SCAN_TEXT_BYTES,
    MAX_SKILL_FILES,
    parseSkillMarkdown,
    testEnvironmentOf,
    SKILL_FILE_NAME,
    SkillFilePath,
    SkillInvocation,
    skillFolderFiles,
    type ScannedSkill,
    type ScanSkipReason,
    type SkillIndexFile,
    type SkillSettings,
    type SkippedFile,
} from '@landed/contracts';

// Skill folders on a worker: what a scan indexes and a live read returns from a repository's
// main branch (git) or a machine's `~/.claude/skills` (the file system), and how a Landed
// skill is written to a run's plugin or a repository (binary files by their bytes from
// Landed, executable files with the executable bit).

/** The bytes of a binary skill file, by SHA-256, from Landed. */
export type SkillBlobSource = (sha256: string) => Promise<Uint8Array>;

const utf8 = new TextDecoder('utf-8', { fatal: true });

/** The bytes as text; null for binary content (a NUL byte, or not UTF-8). */
export function textOf(bytes: Uint8Array): string | null {
    if (bytes.includes(0)) return null;
    try {
        return utf8.decode(bytes);
    } catch {
        return null;
    }
}

/** One entry of a skill folder, from git or the file system, before it is read. */
export interface FolderEntry {
    /** Inside the skill folder, `/`-separated. */
    readonly path: string;
    readonly size: number;
    /** A regular file; anything else (a link, a submodule) is left out as `notAFile`. */
    readonly isFile: boolean;
    readonly executable: boolean;
    readonly read: () => Promise<Uint8Array>;
}

/** One file of a skill folder as read: its index entry, and its bytes when kept. */
export interface CollectedFile extends SkillIndexFile {
    readonly bytes: Uint8Array | null;
}

/** What a skill folder holds within Landed's limits, and what was left out, with why. */
export interface CollectedSkill {
    readonly files: CollectedFile[];
    readonly skipped: SkippedFile[];
}

/**
 * Reads a skill folder's entries within the limits: text files up to `MAX_SCAN_TEXT_BYTES`,
 * binary files up to `MAX_SCAN_BINARY_BYTES`, `MAX_SCAN_SKILL_BYTES` in all and
 * `MAX_SKILL_FILES` extra files. Hidden files (`.DS_Store`, `.gitkeep`) are left out silently;
 * everything else left out is listed with why. SKILL.md is read first, so a large folder never
 * loses it to the total. `keepBytes` keeps each file's bytes (a live read); a scan keeps only
 * SKILL.md's.
 */
export async function collectSkill(
    entries: readonly FolderEntry[],
    keepBytes: boolean,
): Promise<CollectedSkill> {
    const files: CollectedFile[] = [];
    const skipped: SkippedFile[] = [];
    let total = 0;
    const ordered = [...entries].sort((a, b) =>
        a.path === SKILL_FILE_NAME
            ? -1
            : b.path === SKILL_FILE_NAME
              ? 1
              : a.path.localeCompare(b.path),
    );
    for (const entry of ordered) {
        const { path } = entry;
        if (path.split('/').some((part) => part.startsWith('.'))) continue;
        const skip = (reason: ScanSkipReason) => skipped.push({ path, reason });
        if (!entry.isFile) {
            skip('notAFile');
            continue;
        }
        if (path !== SKILL_FILE_NAME && !SkillFilePath.safeParse(path).success) {
            skip('badPath');
            continue;
        }
        if (entry.size > MAX_SCAN_BINARY_BYTES) {
            skip('tooLarge');
            continue;
        }
        if (total + entry.size > MAX_SCAN_SKILL_BYTES) {
            skip('totalCap');
            continue;
        }
        if (path !== SKILL_FILE_NAME && files.length > MAX_SKILL_FILES) {
            skip('tooMany');
            continue;
        }
        const bytes = await entry.read();
        const binary = textOf(bytes) === null;
        if (!binary && bytes.length > MAX_SCAN_TEXT_BYTES) {
            skip('tooLarge');
            continue;
        }
        if (path === SKILL_FILE_NAME && binary) {
            skip('binary');
            continue;
        }
        total += bytes.length;
        files.push({
            path,
            size: bytes.length,
            binary,
            executable: entry.executable,
            bytes: keepBytes || path === SKILL_FILE_NAME ? bytes : null,
        });
    }
    return { files, skipped };
}

/**
 * The index entry of a collected skill folder: name, description and who uses it from
 * SKILL.md's frontmatter (the folder's name when it has none), and its files' metadata.
 * Undefined without a readable SKILL.md.
 */
export function scannedSkillOf(
    folder: string,
    path: string,
    collected: CollectedSkill,
): ScannedSkill | undefined {
    const skillFile = collected.files.find((file) => file.path === SKILL_FILE_NAME);
    const text = skillFile?.bytes ? textOf(skillFile.bytes) : null;
    if (text === null) return undefined;
    const markdown = parseSkillMarkdown(text);
    return {
        path,
        folder,
        name: (markdown.name ?? folder).slice(0, 200),
        description: (markdown.description ?? '').slice(0, 2000),
        invocation: markdown.explicitOnly
            ? SkillInvocation.enum.explicit
            : SkillInvocation.enum.auto,
        files: collected.files.map(({ path: file, size, binary, executable }) => ({
            path: file,
            size,
            binary,
            executable,
        })),
        skipped: collected.skipped,
        environment: testEnvironmentOf(text, folder),
    };
}

/**
 * Every entry under a folder of the file system, by path inside it: regular files with their
 * size and executable bit, anything else (links, sockets) as not a file. Links are never
 * followed, so nothing outside the folder is read.
 */
export async function folderEntries(root: string): Promise<FolderEntry[]> {
    const entries: FolderEntry[] = [];
    const walk = async (dir: string): Promise<void> => {
        for (const name of (await readdir(dir)).sort()) {
            const full = join(dir, name);
            const path = relative(root, full).split(sep).join('/');
            const info = await lstat(full);
            if (info.isDirectory()) {
                if (!name.startsWith('.')) await walk(full);
                continue;
            }
            entries.push({
                path,
                size: info.size,
                isFile: info.isFile(),
                executable: info.isFile() && (info.mode & 0o111) !== 0,
                read: () => readFile(full),
            });
        }
    };
    await walk(root);
    return entries;
}

/** Whether a path is a folder (following a link, as Claude Code does for a skill's folder). */
export async function isFolder(path: string): Promise<boolean> {
    const info = await stat(path).catch(() => null);
    return info?.isDirectory() ?? false;
}

/** Writes bytes at a relative path inside `root`, refusing a path that leaves it. */
export async function writeInside(
    root: string,
    path: string,
    content: string | Uint8Array,
    mode = 0o600,
): Promise<void> {
    const target = resolve(root, path);
    const inside = relative(root, target);
    if (inside === '' || inside === '..' || inside.startsWith(`..${sep}`)) {
        throw new Error(`A skill file path leaves its folder: ${path}`);
    }
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content, { mode });
    await chmod(target, mode);
}

/** Where a Landed skill is written: a run's private plugin, or a repository's folder. */
export type SkillWriteMode = 'run' | 'repo';

/**
 * Writes a Landed skill's folder under `skillsDir`: SKILL.md with its frontmatter, its text
 * files, and its binary files with their bytes from Landed. Files are private (0600, 0700 when
 * executable) in a run's plugin; 0644 (0755 when executable) in a repository.
 */
export async function writeSkill(
    skillsDir: string,
    skill: Pick<
        SkillSettings,
        'folderName' | 'name' | 'description' | 'invocation' | 'body' | 'files'
    >,
    mode: SkillWriteMode,
    blobs: SkillBlobSource,
): Promise<void> {
    const folder = join(skillsDir, skill.folderName);
    for (const file of skillFolderFiles(skill)) {
        const fileMode =
            mode === 'run' ? (file.executable ? 0o700 : 0o600) : file.executable ? 0o755 : 0o644;
        const content = file.blob === null ? file.content : await blobs(file.blob.sha256);
        await writeInside(folder, file.path, content, fileMode);
    }
}

/**
 * Copies a skill folder of a repository's worktree into a run's plugin: regular files only,
 * modes kept (so scripts stay executable); links are left out, so nothing outside the folder
 * is copied.
 */
export async function copySkillFolder(from: string, to: string): Promise<void> {
    await cp(from, to, {
        recursive: true,
        dereference: false,
        filter: async (source) => {
            const info = await lstat(source);
            return info.isDirectory() || info.isFile();
        },
    });
}
