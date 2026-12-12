import { git } from './workspace';

// Landed commits on a ticket's branch only in its own worktrees, and only in three places: Push
// & PR (what is uncommitted, as `<KEY>-<n>: <title>`), before an agent splits its ticket into
// sub-tickets (so their branches start from the work so far), and before a sub-ticket's branch
// is merged into its parent's (what the sub-ticket left uncommitted). Hooks are skipped
// (`--no-verify`); Landed's own name is used when git has none.

/** Whether the worktree has changes git does not have in a commit (untracked files too). */
export async function isDirty(worktree: string): Promise<boolean> {
    return (await git(worktree, ['status', '--porcelain'])) !== '';
}

/** Commits everything uncommitted in the worktree; false when there was nothing to commit. */
export async function commitPending(worktree: string, message: string): Promise<boolean> {
    if (!(await isDirty(worktree))) return false;
    await git(worktree, ['add', '--all']);
    await git(worktree, [
        ...(await identityOf(worktree)),
        'commit',
        '--no-verify',
        '--quiet',
        '-m',
        message,
    ]);
    return true;
}

/** `-c user.name=… -c user.email=…` when git has no identity there; nothing otherwise. */
export async function identityOf(worktree: string): Promise<string[]> {
    const named = (await git(worktree, ['config', 'user.email']).catch(() => '')) !== '';
    return named ? [] : ['-c', 'user.name=Landed', '-c', 'user.email=landed@localhost'];
}
