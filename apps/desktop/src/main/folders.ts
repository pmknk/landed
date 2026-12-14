import { BrowserWindow, dialog } from 'electron';
import { realpath, stat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import type { FolderPick, PickedFolder } from '@landed/contracts';
import { run } from './processes.js';
import { childEnv, findOnPath } from './runtime.js';

// The native folder dialog for the web app in desktop mode, where the worker is on this
// computer: "Choose folder" for a local worker's repository folder, a pages folder, the data
// folder. A repository folder is read with git like a worker's own pick
// (apps/cli/src/jobs/pick-folder.ts): its root, main branch and origin (no credentials).

/** The native folder dialog; null when cancelled. */
export async function chooseFolder(
    parent: BrowserWindow | null,
    title: string,
): Promise<string | null> {
    const options: Electron.OpenDialogOptions = {
        title,
        properties: ['openDirectory', 'createDirectory', 'dontAddToRecent'],
    };
    const result =
        parent === null
            ? await dialog.showOpenDialog(options)
            : await dialog.showOpenDialog(parent, options);
    return result.canceled || result.filePaths.length === 0 ? null : (result.filePaths[0] ?? null);
}

const withoutTrailingSeparator = (path: string): string => {
    const trimmed = path.replace(/[\\/]+$/, '');
    if (trimmed === '') return path.slice(0, 1);
    if (/^[A-Za-z]:$/.test(trimmed)) return `${trimmed}${path.charAt(2) || '\\'}`;
    return trimmed;
};

async function git(cwd: string, args: readonly string[]): Promise<string | null> {
    const file = findOnPath('git');
    if (file === null) return null;
    const result = await run(file, args, {
        cwd,
        env: childEnv({ GIT_TERMINAL_PROMPT: '0' }),
        timeoutMs: 10_000,
    });
    return result.code === 0 ? result.stdout.trim() : null;
}

async function mainBranchOf(root: string): Promise<string | null> {
    const remoteHead = await git(root, [
        'symbolic-ref',
        '--quiet',
        '--short',
        'refs/remotes/origin/HEAD',
    ]);
    if (remoteHead !== null && remoteHead.startsWith('origin/'))
        return remoteHead.slice('origin/'.length);
    for (const branch of ['main', 'master']) {
        if ((await git(root, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])) !== null)
            return branch;
    }
    const current = await git(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
    return current === null || current === '' ? null : current;
}

async function inspectFolder(picked: string): Promise<PickedFolder> {
    const path = withoutTrailingSeparator(resolve(picked));
    const top = await git(path, ['rev-parse', '--show-toplevel']);
    const root = top === null || top === '' ? null : withoutTrailingSeparator(resolve(top));
    const real = (folder: string) => realpath(folder).catch(() => resolve(folder));
    const gitRepo = root !== null && (await real(root)) === (await real(path));
    const remote = root === null ? null : await git(root, ['remote', 'get-url', 'origin']);
    return {
        path,
        name: basename(path),
        gitRepo,
        repoRoot: root !== null && !gitRepo ? root : null,
        mainBranch: root === null ? null : await mainBranchOf(root),
        remoteUrl:
            remote === null || remote === ''
                ? null
                : remote.replace(/^(https?:\/\/)[^@/]*@/i, '$1'),
    };
}

/** The dialog, then what the folder is, in the shape a worker's "Choose folder" answers. */
export async function pickRepositoryFolder(parent: BrowserWindow | null): Promise<FolderPick> {
    const picked = await chooseFolder(parent, 'Choose the repository folder');
    if (picked === null) return { outcome: 'cancelled', folder: null };
    const isFolder = await stat(picked).then(
        (found) => found.isDirectory(),
        () => false,
    );
    if (!isFolder) return { outcome: 'cancelled', folder: null };
    return { outcome: 'picked', folder: await inspectFolder(picked) };
}
