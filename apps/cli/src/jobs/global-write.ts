import { lstat, mkdir, realpath, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, posix, relative } from 'node:path';
import {
    GLOBAL_WRITE_DATA,
    globalPathOf,
    isFolderItem,
    REPO_JOB_DONE_OUTPUT,
    type GlobalWriteResult,
    type WorkerJob,
} from '@landed/contracts';
import type { JobContext, JobOutcome } from './job-context';
import { assertNoLinkOnPath, writeItemFiles } from './repo-write';
import { WorkspaceError } from './workspace';

// `writeGlobal`: a skill, an agent or `CLAUDE.md` written to (or removed from) `~/.claude` on
// this machine, for a person who confirmed the worker and the path in the web app.
//
// The write is atomic: the item is written in full next to its place, under
// `~/.claude/.landed-tmp-<job id>`, then renamed over the old one (which is first renamed
// aside and removed after). Nothing is written through a symbolic link: `~/.claude` itself
// may be one (it is resolved once), but no part under it may be.

/** `~/.claude`, resolved when it is a link (a dotfiles setup), created when it is missing. */
async function claudeHome(): Promise<string> {
    const home = join(homedir(), '.claude');
    await mkdir(home, { recursive: true });
    return realpath(home);
}

export async function runWriteGlobal(context: JobContext, job: WorkerJob): Promise<JobOutcome> {
    const spec = job.testRun?.writeGlobal ?? null;
    if (spec === null) throw new Error('The job has no item to write.');
    const { reporter } = context;
    const path = globalPathOf(spec.item);
    if (path === null) {
        throw new WorkspaceError(
            `A ${spec.item.kind} named ${spec.item.name} has no place in ~/.claude.`,
        );
    }
    const normal = posix.normalize(path);
    if (normal.startsWith('..') || posix.isAbsolute(normal) || normal !== path) {
        throw new WorkspaceError(`The path ${path} leaves ~/.claude.`);
    }
    const shown = `~/.claude/${path}`;
    const root = await claudeHome();
    await assertNoLinkOnPath(root, path);
    const target = join(root, path);
    if (relative(root, target).startsWith('..')) {
        throw new WorkspaceError(`The path ${path} leaves ~/.claude.`);
    }
    const finish = (result: GlobalWriteResult): JobOutcome => ({
        kind: 'finish',
        finish: { output: REPO_JOB_DONE_OUTPUT, data: { [GLOBAL_WRITE_DATA]: result } },
    });
    const existing = await lstat(target).catch(() => null);
    if (spec.files === null) {
        reporter.status(`Removing ${shown}`);
        if (existing !== null) await rm(target, { recursive: true, force: true });
        reporter.log(existing === null ? `${shown} was not there` : `Removed ${shown}`);
        return finish({ item: spec.item, path: shown, removed: true });
    }
    reporter.status(`Writing ${shown}`);
    await mkdir(dirname(target), { recursive: true });
    const temp = join(root, `.landed-tmp-${job.id}`);
    const aside = join(root, `.landed-old-${job.id}`);
    await rm(temp, { recursive: true, force: true });
    try {
        const folder = isFolderItem(spec.item);
        const staged = folder ? temp : join(temp, 'item');
        if (!folder) await mkdir(temp, { recursive: true });
        await writeItemFiles(staged, folder, spec.files, (sha256) =>
            context.api.skillBlob(sha256, context.signal),
        );
        if (existing !== null) await rename(target, aside);
        try {
            await rename(staged, target);
        } catch (error) {
            if (existing !== null) await rename(aside, target).catch(() => undefined);
            throw error;
        }
        await rm(aside, { recursive: true, force: true });
    } finally {
        await rm(temp, { recursive: true, force: true });
    }
    reporter.log(`Wrote ${shown}: ${spec.files.length} file${spec.files.length === 1 ? '' : 's'}`);
    return finish({ item: spec.item, path: shown, removed: false });
}
