import type { PickFolderEnd } from './usePickFolder';

/** What a folder dialog left to say under a folder: not a repository, its root, or a failure. */
export type PickNotice =
    | { readonly kind: 'notGit' }
    | { readonly kind: 'repoRoot'; readonly root: string; readonly mainBranch: string | null }
    | { readonly kind: 'noDisplay' | 'timedOut' | 'offline' }
    | { readonly kind: 'failed'; readonly error: string | null };

/** What a dialog's end leaves to say; null when there is nothing (picked a repository, or cancelled). */
export function noticeOf(end: PickFolderEnd): PickNotice | null {
    if (end.kind !== 'pick') return end;
    const { outcome, folder } = end.pick;
    if (outcome === 'cancelled') return null;
    if (outcome !== 'picked') return { kind: outcome };
    if (folder === null) return { kind: 'failed', error: null };
    if (folder.gitRepo) return null;
    if (folder.repoRoot !== null) {
        return { kind: 'repoRoot', root: folder.repoRoot, mainBranch: folder.mainBranch };
    }
    return { kind: 'notGit' };
}
