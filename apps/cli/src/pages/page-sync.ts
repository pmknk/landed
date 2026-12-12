import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { watch, type FSWatcher } from 'node:fs';
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import {
    MAX_PAGE_BYTES,
    MAX_PAGE_FILES,
    PAGE_FILE_TYPES,
    PageFolderName,
    pageFileExtension,
    readPageManifest,
    type PageFile,
    type PageFolderEntry,
    type WorkerPageRef,
    type WorkerPagesSync,
    type WorkerPagesSyncAnswer,
} from '@landed/contracts';
import { childEnv } from '../shared/child-process';
import type { WorkerApiClient } from '../worker/api-client';

// Pages from this machine (`landed worker --pages-dir <path>`, repeatable): every subfolder of
// an allowed folder with an index.html is a page folder. The worker tells Landed what it found
// (and what it found under `.landed/pages/` on the main branch of each repository Landed knows
// on this worker), and sends the files of the folders Landed asks for: only text and images,
// at most 2 MB per page. Nothing outside the allowed folders is ever read for pages; links are
// not followed. It syncs every 15 s, and about a second after a change in an allowed folder.

const SYNC_SECONDS = 15;
const PAGES_PATH = '.landed/pages';

/** An allowed folder: its absolute path and how it is shown (`~/landed-pages`). */
export interface PagesDir {
    readonly path: string;
    readonly shown: string;
}

/** `--pages-dir` values as absolute paths, each shown with `~` for the home folder. */
export function pagesDirsOf(values: readonly string[]): PagesDir[] {
    const home = homedir();
    return values.map((value) => {
        const path = resolve(value.replace(/^~(?=$|\/)/, home));
        const shown =
            path === home || path.startsWith(home + sep) ? `~${path.slice(home.length)}` : path;
        return { path, shown };
    });
}

const hashOf = (files: readonly PageFile[]): string => {
    const hash = createHash('sha256');
    for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
        hash.update(file.path).update('\0').update(file.content).update('\0');
    }
    return hash.digest('hex');
};

/** A page folder's files: text and images only, no links, no dotfiles, within the limits. */
async function readFolder(root: string): Promise<{ files: PageFile[]; error: string | null }> {
    const files: PageFile[] = [];
    let total = 0;
    const walk = async (dir: string): Promise<string | null> => {
        for (const entry of await readdir(dir, { withFileTypes: true })) {
            if (entry.name.startsWith('.')) continue;
            const path = join(dir, entry.name);
            if (entry.isDirectory()) {
                const error = await walk(path);
                if (error) return error;
                continue;
            }
            if (!entry.isFile()) continue;
            const type = PAGE_FILE_TYPES[pageFileExtension(entry.name)];
            if (!type) continue;
            const bytes = await readFile(path);
            total += bytes.length;
            if (total > MAX_PAGE_BYTES) return 'More than 2 MB of text and images.';
            if (files.length >= MAX_PAGE_FILES) return 'More than 100 files.';
            files.push({
                path: relative(root, path).split(sep).join('/'),
                encoding: type.binary ? 'base64' : 'utf8',
                content: bytes.toString(type.binary ? 'base64' : 'utf8'),
            });
        }
        return null;
    };
    const error = await walk(root);
    return { files, error };
}

function entryOf(folder: string, files: readonly PageFile[], error: string | null) {
    const hasIndex = files.some(({ path }) => path === 'index.html');
    const manifestText = files.find(({ path }) => path === 'page.json')?.content ?? null;
    const manifest = readPageManifest(manifestText, folder);
    return {
        folder,
        hasIndex,
        hasManifest: manifestText !== null,
        title: manifestText !== null && manifest.error === null ? manifest.manifest.title : null,
        permissions: manifest.manifest.permissions,
        error: error ?? manifest.error,
        hash: hasIndex ? hashOf(files) : null,
    } satisfies PageFolderEntry;
}

/** The page folders of one allowed folder, read from disk. */
async function scanDir(dir: PagesDir): Promise<WorkerPagesSync['dirs'][number]> {
    try {
        const real = await realpath(dir.path);
        const folders: PageFolderEntry[] = [];
        for (const entry of await readdir(real, { withFileTypes: true })) {
            if (!entry.isDirectory() || !PageFolderName.safeParse(entry.name).success) continue;
            const stat = await lstat(join(real, entry.name));
            if (stat.isSymbolicLink()) continue;
            const { files, error } = await readFolder(join(real, entry.name));
            folders.push(entryOf(entry.name, files, error));
        }
        folders.sort((a, b) => a.folder.localeCompare(b.folder));
        return { dir: dir.shown, folders, error: null };
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        return {
            dir: dir.shown,
            folders: [],
            error: code === 'ENOENT' ? 'The folder does not exist.' : 'The folder cannot be read.',
        };
    }
}

function git(cwd: string, args: readonly string[]): Promise<Buffer> {
    return new Promise((done, fail) => {
        execFile(
            'git',
            [...args],
            { cwd, env: childEnv(), encoding: 'buffer', maxBuffer: 8 * MAX_PAGE_BYTES },
            (error, stdout) => (error ? fail(error) : done(stdout)),
        );
    });
}

/** The branch to read: the local main branch, else the remote's. */
async function branchOf(folder: string, mainBranch: string): Promise<string | null> {
    for (const ref of [mainBranch, `origin/${mainBranch}`]) {
        try {
            await git(folder, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
            return ref;
        } catch {
            // try the next
        }
    }
    return null;
}

/** A repository's page folders on its main branch, with their files, by folder. */
async function readRepository(
    folder: string,
    mainBranch: string,
): Promise<Map<string, { files: PageFile[]; error: string | null }>> {
    const pages = new Map<string, { files: PageFile[]; error: string | null }>();
    const branch = await branchOf(folder, mainBranch);
    if (branch === null) return pages;
    let listing: string;
    try {
        listing = (
            await git(folder, ['ls-tree', '-r', '-z', '--long', branch, '--', `${PAGES_PATH}/`])
        ).toString('utf8');
    } catch {
        return pages;
    }
    for (const line of listing.split('\0').filter(Boolean)) {
        // `<mode> blob <oid> <size>\t<path>`
        const [meta, path] = line.split('\t') as [string, string];
        const [mode, type] = meta.split(/\s+/);
        if (type !== 'blob' || mode === '120000') continue;
        const inside = path.slice(PAGES_PATH.length + 1);
        const [name, ...rest] = inside.split('/');
        if (!name || rest.length === 0 || !PageFolderName.safeParse(name).success) continue;
        const filePath = rest.join('/');
        if (filePath.split('/').some((part) => part.startsWith('.'))) continue;
        const fileType = PAGE_FILE_TYPES[pageFileExtension(filePath)];
        const page = pages.get(name) ?? { files: [], error: null };
        pages.set(name, page);
        if (!fileType || page.error) continue;
        const bytes = await git(folder, ['show', `${branch}:${path}`]);
        const total = page.files.reduce(
            (sum, file) => sum + Buffer.byteLength(file.content, file.encoding),
            0,
        );
        if (total + bytes.length > MAX_PAGE_BYTES) {
            page.error = 'More than 2 MB of text and images.';
            continue;
        }
        page.files.push({
            path: filePath,
            encoding: fileType.binary ? 'base64' : 'utf8',
            content: bytes.toString(fileType.binary ? 'base64' : 'utf8'),
        });
    }
    return pages;
}

/**
 * Keeps Landed's copies of this machine's pages up to date until `stop` is aborted. Failures
 * are logged once per kind and retried at the next sync.
 */
export class PageSync {
    private repositories: WorkerPagesSyncAnswer['repositories'] = [];
    private watchers: FSWatcher[] = [];
    private timer: NodeJS.Timeout | undefined;
    private running = false;
    private again = false;
    private lastError = '';

    constructor(
        private readonly api: WorkerApiClient,
        private readonly dirs: readonly PagesDir[],
        private readonly stop: AbortSignal,
    ) {}

    start(): void {
        for (const dir of this.dirs) {
            try {
                const watcher = watch(dir.path, { recursive: true }, () => this.soon());
                watcher.on('error', () => undefined);
                this.watchers.push(watcher);
            } catch {
                // A folder that cannot be watched is still read every 15 s.
            }
        }
        const interval = setInterval(() => void this.sync(), SYNC_SECONDS * 1000);
        this.stop.addEventListener(
            'abort',
            () => {
                clearInterval(interval);
                clearTimeout(this.timer);
                for (const watcher of this.watchers) watcher.close();
            },
            { once: true },
        );
        void this.sync();
    }

    private soon(): void {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.sync(), 1000);
    }

    private async sync(): Promise<void> {
        if (this.stop.aborted) return;
        if (this.running) {
            this.again = true;
            return;
        }
        this.running = true;
        try {
            const dirs = await Promise.all(this.dirs.map(scanDir));
            const repoPages = new Map<string, Awaited<ReturnType<typeof readRepository>>>();
            for (const repository of this.repositories) {
                repoPages.set(
                    repository.repositoryId,
                    await readRepository(repository.folder, repository.mainBranch).catch(
                        () => new Map(),
                    ),
                );
            }
            const sync: WorkerPagesSync = {
                dirs,
                repositories: [...repoPages].map(([repositoryId, pages]) => ({
                    repositoryId,
                    folders: [...pages].map(([folder, { files, error }]) =>
                        entryOf(folder, files, error),
                    ),
                })),
            };
            const answer = await this.api.syncPages(sync, this.stop);
            const knewRepositories = this.repositories.length;
            this.repositories = answer.repositories;
            for (const ref of answer.want) await this.send(ref, repoPages);
            if (knewRepositories === 0 && this.repositories.length > 0) this.again = true;
            this.lastError = '';
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (!this.stop.aborted && message !== this.lastError) {
                console.error(`! Pages: ${message}`);
                this.lastError = message;
            }
        } finally {
            this.running = false;
            if (this.again) {
                this.again = false;
                this.soon();
            }
        }
    }

    /** Reads one wanted folder again (it may have changed since the scan) and sends it. */
    private async send(
        ref: WorkerPageRef,
        repoPages: Map<string, Awaited<ReturnType<typeof readRepository>>>,
    ): Promise<void> {
        let files: PageFile[] | undefined;
        if (ref.kind === 'dir') {
            const dir = this.dirs.find(({ shown }) => shown === ref.dir);
            if (!dir || !PageFolderName.safeParse(ref.folder).success) return;
            const root = join(await realpath(dir.path), ref.folder);
            if ((await lstat(root)).isSymbolicLink()) return;
            const read = await readFolder(root);
            if (read.error) return;
            files = read.files;
        } else {
            files = repoPages.get(ref.repositoryId)?.get(ref.folder)?.files;
        }
        if (!files) return;
        await this.api.sendPageBundle({ ref, hash: hashOf(files), files }, this.stop);
        console.log(`✓ Page ${ref.folder} sent to Landed`);
    }
}
