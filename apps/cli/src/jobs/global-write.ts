import { randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, posix, relative } from 'node:path';
import {
    GLOBAL_SCAN_DATA,
    GLOBAL_WRITE_DATA,
    globalPathOf,
    isFolderItem,
    REPO_JOB_DONE_OUTPUT,
    type GlobalWriteResult,
    type WorkerJob,
} from '@landed/contracts';
import type { JobContext, JobOutcome } from './job-context';
import { scanGlobalItems } from './repo-skills';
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
export async function claudeHome(): Promise<string> {
    const home = join(homedir(), '.claude');
    await mkdir(home, { recursive: true });
    return realpath(home);
}

/** One file written in `~/.claude`: where, as a person reads it, and its size before and after. */
export interface WrittenFile {
    readonly path: string;
    readonly beforeBytes: number | null;
    readonly afterBytes: number;
}

/**
 * Replaces ONE file of an item that is already in `~/.claude` (a skill's `SKILL.md`, an agent
 * file), atomically: written next to it as `.landed-tmp-<id>` in the same folder, then renamed
 * over it, keeping its mode. `path` is from `~/.claude`; nothing on it may be a symbolic link,
 * and the file must be there already: this never makes a new item.
 */
export async function replaceGlobalFile(
    path: string,
    content: Uint8Array | string,
): Promise<WrittenFile> {
    const normal = posix.normalize(path);
    if (normal.startsWith('..') || posix.isAbsolute(normal) || normal !== path) {
        throw new WorkspaceError(`The path ${path} leaves ~/.claude.`);
    }
    const shown = `~/.claude/${path}`;
    const root = await claudeHome();
    await assertNoLinkOnPath(root, path);
    const target = join(root, ...path.split('/'));
    if (relative(root, target).startsWith('..')) {
        throw new WorkspaceError(`The path ${path} leaves ~/.claude.`);
    }
    const before = await lstat(target).catch(() => null);
    if (before === null) throw new WorkspaceError(`${shown} is not there on this machine.`);
    if (!before.isFile()) throw new WorkspaceError(`${shown} is not a file.`);
    const temp = join(dirname(target), `.landed-tmp-${randomUUID()}`);
    try {
        await writeFile(temp, content, { flag: 'wx', mode: 0o600 });
        await chmod(temp, before.mode & 0o777);
        await rename(temp, target);
    } finally {
        await rm(temp, { force: true });
    }
    const after = await lstat(target);
    return { path: shown, beforeBytes: before.size, afterBytes: after.size };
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
    // The machine is read again right after the write, so Landed's index shows it at once.
    const finishWithScan = async (result: GlobalWriteResult): Promise<JobOutcome> => {
        const outcome = finish(result);
        const scan = await scanGlobalItems(() => undefined).catch(() => null);
        if (scan === null || outcome.kind !== 'finish') return outcome;
        return {
            kind: 'finish',
            finish: {
                ...outcome.finish,
                data: { ...outcome.finish.data, [GLOBAL_SCAN_DATA]: scan },
            },
        };
    };
    const existing = await lstat(target).catch(() => null);
    if (spec.files === null) {
        reporter.status(`Removing ${shown}`);
        if (existing !== null) await rm(target, { recursive: true, force: true });
        reporter.log(existing === null ? `${shown} was not there` : `Removed ${shown}`);
        return finishWithScan({ item: spec.item, path: shown, removed: true, files: [] });
    }
    reporter.status(`Writing ${shown}`);
    if (spec.keepOtherFiles) {
        // Only these files of an item that is there: each replaced in place, the rest kept.
        if (existing === null) throw new WorkspaceError(`${shown} is not there on this machine.`);
        const folder = isFolderItem(spec.item);
        const written: WrittenFile[] = [];
        for (const file of spec.files) {
            const content =
                file.blob === null
                    ? file.content
                    : await context.api.skillBlob(file.blob.sha256, context.signal);
            const inside = folder ? `${path}/${file.path}` : path;
            const done = await replaceGlobalFile(inside, content);
            reporter.log(`Wrote ${done.path}: ${done.beforeBytes ?? 0} → ${done.afterBytes} bytes`);
            written.push(done);
        }
        return finishWithScan({ item: spec.item, path: shown, removed: false, files: written });
    }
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
    return finishWithScan({ item: spec.item, path: shown, removed: false, files: [] });
}
