import {
    MERGE_OUTPUT_CONFLICT,
    MERGE_OUTPUT_MERGED,
    type MergeResult,
    type WorkerJob,
} from '@landed/contracts';
import { commitPending, identityOf } from './commit';
import type { JobContext, JobOutcome } from './job-context';
import { git, succeeds, worktreeOfBranch } from './workspace';

// A Wait on sub-tickets, once every sub-ticket is done: merges each one's branch into the
// ticket's branch, in the order they were made, in each repository it worked in — `git merge
// --no-ff` in the ticket's worktree. What a sub-ticket left uncommitted in its own worktree is
// committed there first (`<KEY>-<n>: <title>`), and so is what the ticket's worktree holds. A
// branch that is merged already is skipped. On a conflict the merge is aborted (the worktree is
// as before) and the job answers which sub-ticket, repository and files; the ticket is then
// stuck for a person to retry, skip that sub-ticket or stop. Nothing is pushed.

export async function runMergeSubTicketsJob(
    context: JobContext,
    job: WorkerJob,
): Promise<JobOutcome> {
    const spec = job.mergeSubTickets;
    if (spec === null) throw new Error('The job has no sub-tickets to merge.');
    const { reporter, workspace } = context;
    const finish = (output: string, result: MergeResult): JobOutcome => ({
        kind: 'finish',
        finish: { output, data: { merged: result.merged, conflict: result.conflict } },
    });
    const merged: string[] = [];
    // Each line goes to the job's log and, as a note, to the Run tab's log.
    const say = (text: string, level: 'info' | 'warn' | 'error' = 'info') => {
        reporter.log(text);
        reporter.note(level, text);
    };
    reporter.status('Merging sub-tickets');
    for (const repo of workspace.repos) {
        const message = `${job.ticket.key}: work before merging sub-tickets`;
        if (await commitPending(repo.worktree, message)) {
            say(`${repo.repository.key}: committed the uncommitted changes — "${message}"`);
        }
    }
    for (const sub of spec.subTickets) {
        for (const repo of workspace.repos) {
            const key = repo.repository.key;
            if (!sub.repos.includes(key)) continue;
            const folder = repo.repository.folder;
            const exists = await succeeds(folder, [
                'show-ref',
                '--verify',
                '--quiet',
                `refs/heads/${sub.branch}`,
            ]);
            if (!exists) {
                throw new Error(
                    `${sub.key}'s branch ${sub.branch} is not in ${key} on this machine (${folder}); it ran on another machine.`,
                );
            }
            const theirs = await worktreeOfBranch(folder, sub.branch);
            if (theirs !== null && (await commitPending(theirs, `${sub.key}: ${sub.title}`))) {
                say(`${key}: committed what ${sub.key} left uncommitted on ${sub.branch}`);
            }
            if (
                await succeeds(repo.worktree, ['merge-base', '--is-ancestor', sub.branch, 'HEAD'])
            ) {
                say(`${key}: ${sub.branch} (${sub.key}) is merged already`);
                continue;
            }
            try {
                await git(repo.worktree, [
                    ...(await identityOf(repo.worktree)),
                    'merge',
                    '--no-ff',
                    '--no-edit',
                    '-m',
                    `Merge ${sub.key}: ${sub.title}`.slice(0, 300),
                    sub.branch,
                ]);
            } catch (error) {
                const conflicted = await git(repo.worktree, [
                    'diff',
                    '--name-only',
                    '--diff-filter=U',
                ]).catch(() => '');
                const files = conflicted.split('\n').filter((file) => file !== '');
                await git(repo.worktree, ['merge', '--abort']).catch(() => undefined);
                if (files.length === 0) throw error;
                say(
                    `✗ ${key}: merging ${sub.branch} (${sub.key}) into ${repo.branch} conflicts in ${files.join(', ')}; the merge was aborted`,
                    'error',
                );
                return finish(MERGE_OUTPUT_CONFLICT, {
                    merged,
                    conflict: { subTicket: sub.key, repo: key, files: files.slice(0, 200) },
                });
            }
            const head = await git(repo.worktree, ['rev-parse', '--short', 'HEAD']);
            say(`✓ ${key}: merged ${sub.branch} (${sub.key}) into ${repo.branch} at ${head}`);
        }
        merged.push(sub.key);
    }
    say(
        `Merged ${merged.length} sub-ticket${merged.length === 1 ? '' : 's'}: ${merged.join(', ')}`,
    );
    return finish(MERGE_OUTPUT_MERGED, { merged, conflict: null });
}
