import { execFile } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, posix } from 'node:path';
import { promisify } from 'node:util';
import {
    exportBranchOf,
    MAX_SCAN_FILE_BYTES,
    MAX_SCAN_SKILL_BYTES,
    MAX_SKILL_FILES,
    MAX_SKILL_TEXT_LENGTH,
    REPO_AGENTS_DIR,
    REPO_JOB_DONE_OUTPUT,
    REPO_SKILLS_DIR,
    SKILL_FILE_NAME,
    SkillFilePath,
    type ExportSkillSpec,
    type JobRepository,
    type PushJobSpec,
    type RepoScan,
    type ScannedAgent,
    type ScannedFile,
    type ScannedSkill,
    type ScanSkipReason,
    type SkillExportResult,
    type SkippedFile,
    type WorkerJob,
} from '@landed/contracts';
import { childEnv } from '../shared/child-process';
import { writeSkill } from './agent/run-folder';
import { gitHubRepoOf } from './github';
import type { JobContext, JobOutcome } from './job-context';
import { prWayOf, prWithApi, prWithGh, pushBranch } from './push';
import {
    git,
    landedHome,
    succeeds,
    worktreeOfBranch,
    WorkspaceError,
    type RepoWorktree,
} from './workspace';

// A repository's skills and agents, read from and written to its main branch.
//
// Scan (`scanRepo`): everything is read from the main branch as committed, never from the
// folder's files, so uncommitted changes and other branches never leak in:
//   git rev-parse --show-toplevel / --show-prefix          the repository and the folder in it
//   git rev-parse --verify --quiet <main>^{commit}          the commit that is read
//   git ls-tree -r -z --long --full-tree <main> -- <dirs>   the files, their kinds and sizes
//   git show <main>:<path>                                   each file's bytes
//   git log -1 --format=%H <main> -- <skill folder>          the folder's last commit
//
// Export (`exportSkill`): never touches the person's checkout or the main branch, and never
// force-pushes. A throwaway worktree `<landed home>/exports/<id>/` of the branch
// `landed/skill-<folder>` (made from the main branch, or reused when it exists and has the
// main branch in it; one that diverged fails), the skill folder written there, then
//   git add -A -- <path>  and  git commit --no-verify -m "Add skill <name> from Landed"
// then, if asked, `git push <remote> refs/heads/landed/skill-<folder>:…` (push.ts) and the
// pull request with `gh` or GitHub's REST API (push.ts). The worktree is removed afterwards;
// the branch is kept. A dry run only reads what the path has on the main branch.

const exec = promisify(execFile);

/** A file's bytes on a commit (`git show <ref>:<path>`), never trimmed or decoded. */
async function gitBytes(cwd: string, spec: string): Promise<Buffer> {
    try {
        const { stdout } = await exec('git', ['show', spec], {
            cwd,
            env: childEnv({ GIT_TERMINAL_PROMPT: '0' }),
            encoding: 'buffer',
            maxBuffer: 16 * 1024 * 1024,
        });
        return stdout;
    } catch (error) {
        const stderr =
            error instanceof Error && 'stderr' in error && Buffer.isBuffer(error.stderr)
                ? error.stderr.toString('utf8').trim()
                : '';
        throw new WorkspaceError(`git show failed in ${cwd}${stderr === '' ? '' : `: ${stderr}`}`);
    }
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

/** The bytes as text; null for binary content (a NUL byte, or not UTF-8). */
function textOf(bytes: Buffer): string | null {
    if (bytes.includes(0)) return null;
    try {
        return utf8.decode(bytes);
    } catch {
        return null;
    }
}

/** One entry of `git ls-tree --long`. */
interface TreeEntry {
    readonly mode: string;
    readonly type: string;
    readonly size: number;
    /** From the repository's top. */
    readonly path: string;
}

async function listTree(top: string, ref: string, paths: readonly string[]): Promise<TreeEntry[]> {
    const out = await exec(
        'git',
        ['ls-tree', '-r', '-z', '--long', '--full-tree', ref, '--', ...paths],
        { cwd: top, env: childEnv({ GIT_TERMINAL_PROMPT: '0' }), maxBuffer: 64 * 1024 * 1024 },
    ).catch((error: unknown) => {
        throw new WorkspaceError(
            `git ls-tree failed in ${top}: ${error instanceof Error ? error.message : String(error)}`,
        );
    });
    return out.stdout
        .split('\0')
        .filter((line) => line !== '')
        .map((line) => {
            const tab = line.indexOf('\t');
            const [mode = '', type = '', , size = '0'] = line.slice(0, tab).trim().split(/\s+/);
            return { mode, type, size: Number(size) || 0, path: line.slice(tab + 1) };
        });
}

/** The repository's top, the folder's place in it (`''` or `sub/dir/`), and its main commit. */
async function repoPlace(repository: JobRepository) {
    const { folder, mainBranch, key } = repository;
    const named = `The repository "${key}"`;
    if (!isAbsolute(folder)) {
        throw new WorkspaceError(`${named}: its folder ${folder} is not an absolute path.`);
    }
    if (!(await succeeds(folder, ['rev-parse', '--is-inside-work-tree']))) {
        throw new WorkspaceError(
            `${named}: its folder ${folder} is not a git repository on this worker.`,
        );
    }
    if (
        mainBranch.startsWith('-') ||
        !(await succeeds(folder, ['check-ref-format', '--branch', mainBranch]))
    ) {
        throw new WorkspaceError(`${named}: its main branch ${mainBranch} is not a valid name.`);
    }
    const head = await git(folder, ['rev-parse', '--verify', '--quiet', `${mainBranch}^{commit}`])
        .then((sha) => sha)
        .catch(() => '');
    if (head === '') {
        throw new WorkspaceError(
            `${named}: its main branch ${mainBranch} does not exist in ${folder}.`,
        );
    }
    const top = await git(folder, ['rev-parse', '--show-toplevel']);
    const prefix = await git(folder, ['rev-parse', '--show-prefix']);
    return { top, prefix, head, mainBranch };
}

/** Reads text files of the main branch under one folder, within a skill's limits. */
async function readFiles(
    top: string,
    ref: string,
    entries: readonly TreeEntry[],
    base: string,
): Promise<{ files: ScannedFile[]; skipped: SkippedFile[] }> {
    const files: ScannedFile[] = [];
    const skipped: SkippedFile[] = [];
    let total = 0;
    // SKILL.md first, so a large folder never loses it to the total.
    const ordered = [...entries].sort((a, b) => {
        const first = (entry: TreeEntry) => entry.path === `${base}/${SKILL_FILE_NAME}`;
        return first(a) ? -1 : first(b) ? 1 : a.path.localeCompare(b.path);
    });
    for (const entry of ordered) {
        const path = entry.path.slice(base.length + 1);
        // Hidden files (.DS_Store, .gitkeep) are left out silently, as a folder import does.
        if (path.split('/').some((part) => part.startsWith('.'))) continue;
        const skip = (reason: ScanSkipReason) => skipped.push({ path, reason });
        if (entry.type !== 'blob' || entry.mode === '120000') {
            skip('notAFile');
            continue;
        }
        if (path !== SKILL_FILE_NAME && !SkillFilePath.safeParse(path).success) {
            skip('badPath');
            continue;
        }
        if (entry.size > MAX_SCAN_FILE_BYTES) {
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
        const text = textOf(await gitBytes(top, `${ref}:${entry.path}`));
        if (text === null) {
            skip('binary');
            continue;
        }
        if (text.length > MAX_SKILL_TEXT_LENGTH) {
            skip('tooLong');
            continue;
        }
        total += entry.size;
        files.push({ path, content: text });
    }
    return { files, skipped };
}

/** `scanRepo`: the skills and agents on the repository's main branch. */
export async function runScanRepo(context: JobContext, job: WorkerJob): Promise<JobOutcome> {
    const repository = job.project?.repositories[0];
    if (repository === undefined) throw new Error('The job has no repository to read.');
    const { reporter } = context;
    reporter.status(`Reading ${repository.key}'s skills from ${repository.mainBranch}`);
    const { top, prefix, head, mainBranch } = await repoPlace(repository);
    reporter.log(
        `Reading ${repository.key} at ${mainBranch} (${head.slice(0, 7)}), committed files only`,
    );
    const skillsDir = `${prefix}${REPO_SKILLS_DIR}`;
    const agentsDir = `${prefix}${REPO_AGENTS_DIR}`;
    const entries = await listTree(top, head, [skillsDir, agentsDir]);

    const byFolder = new Map<string, TreeEntry[]>();
    for (const entry of entries) {
        if (!entry.path.startsWith(`${skillsDir}/`)) continue;
        const rest = entry.path.slice(skillsDir.length + 1);
        const slash = rest.indexOf('/');
        if (slash <= 0) continue;
        const folder = rest.slice(0, slash);
        byFolder.set(folder, [...(byFolder.get(folder) ?? []), entry]);
    }
    const skills: ScannedSkill[] = [];
    for (const [folder, folderEntries] of [...byFolder].sort(([a], [b]) => a.localeCompare(b))) {
        const base = `${skillsDir}/${folder}`;
        if (!folderEntries.some((entry) => entry.path === `${base}/${SKILL_FILE_NAME}`)) continue;
        const read = await readFiles(top, head, folderEntries, base);
        const commit = await git(top, ['log', '-1', '--format=%H', head, '--', base]);
        skills.push({
            path: `${REPO_SKILLS_DIR}/${folder}`,
            folder,
            commit: commit || head,
            ...read,
        });
        reporter.log(
            `Skill ${folder}: ${read.files.length} files${read.skipped.length > 0 ? `, ${read.skipped.length} left out` : ''}`,
        );
    }

    const agents: ScannedAgent[] = [];
    for (const entry of entries) {
        if (!entry.path.startsWith(`${agentsDir}/`)) continue;
        const name = entry.path.slice(agentsDir.length + 1);
        if (name.includes('/') || !name.endsWith('.md') || name.startsWith('.')) continue;
        const path = `${REPO_AGENTS_DIR}/${name}`;
        const commit =
            (await git(top, ['log', '-1', '--format=%H', head, '--', entry.path])) || head;
        const skipped: ScanSkipReason | null =
            entry.type !== 'blob' || entry.mode === '120000'
                ? 'notAFile'
                : entry.size > MAX_SCAN_FILE_BYTES
                  ? 'tooLarge'
                  : null;
        if (skipped !== null) {
            agents.push({ path, commit, content: '', skipped });
            continue;
        }
        const text = textOf(await gitBytes(top, `${head}:${entry.path}`));
        agents.push({
            path,
            commit,
            content: text ?? '',
            skipped: text === null ? 'binary' : null,
        });
    }
    reporter.log(`Found ${skills.length} skills and ${agents.length} agents`);
    const scan: RepoScan = {
        repositoryKey: repository.key,
        mainBranch,
        headCommit: head,
        skills,
        agents,
    };
    return { kind: 'finish', finish: { output: REPO_JOB_DONE_OUTPUT, data: { scan } } };
}

/** `exportSkill`: the skill's folder committed on `landed/skill-<folder>`, maybe pushed. */
export async function runExportSkill(context: JobContext, job: WorkerJob): Promise<JobOutcome> {
    const repository = job.project?.repositories[0];
    const spec = job.testRun?.exportSkill ?? null;
    const exportId = job.testRun?.id ?? job.id;
    if (repository === undefined || spec === null) {
        throw new Error('The job has no skill or repository to save to.');
    }
    const { reporter } = context;
    const { top, prefix, head, mainBranch } = await repoPlace(repository);
    const fullPath = posix.normalize(`${prefix}${spec.path}`);
    if (fullPath.startsWith('..') || fullPath.split('/').includes('.git')) {
        throw new WorkspaceError(`The path ${spec.path} is not inside the repository.`);
    }
    const branch = exportBranchOf(spec.skill.folderName);
    await git(top, ['check-ref-format', '--branch', branch]);

    reporter.status(`Reading ${spec.path} on ${mainBranch}`);
    const onMain = await listTree(top, head, [fullPath]);
    const existing = await readFiles(top, head, onMain, fullPath);
    const base = { existing: existing.files, existingSkipped: existing.skipped, branch };

    const branchExists = await succeeds(top, [
        'show-ref',
        '--verify',
        '--quiet',
        `refs/heads/${branch}`,
    ]);
    if (branchExists && !(await succeeds(top, ['merge-base', '--is-ancestor', head, branch]))) {
        throw new WorkspaceError(
            `The branch ${branch} exists in ${repository.key} and has diverged from ${mainBranch}. Landed never rewrites it: merge ${mainBranch} into ${branch}, or delete the branch, then save again.`,
        );
    }
    const checkedOut = branchExists ? await worktreeOfBranch(top, branch) : null;
    if (checkedOut !== null) {
        throw new WorkspaceError(
            `The branch ${branch} is checked out at ${checkedOut}. Switch that folder to another branch, then save again.`,
        );
    }
    if (spec.dryRun) {
        reporter.log(
            existing.files.length > 0
                ? `${spec.path} has ${existing.files.length} files on ${mainBranch}`
                : `${spec.path} is not on ${mainBranch} yet`,
        );
        const result: SkillExportResult = {
            ...base,
            dryRun: true,
            commit: null,
            committed: false,
            pushed: false,
            remote: null,
            pr: null,
        };
        return {
            kind: 'finish',
            finish: { output: REPO_JOB_DONE_OUTPUT, data: { export: result } },
        };
    }

    const exportDir = join(landedHome(), 'exports', exportId.replace(/[^A-Za-z0-9-]/g, ''));
    await git(top, ['worktree', 'prune']);
    reporter.status(`Committing ${spec.path} on ${branch}`);
    if (branchExists) {
        await git(top, ['worktree', 'add', exportDir, branch]);
        reporter.log(`Checked out ${branch} in a throwaway worktree at ${exportDir}`);
    } else {
        await git(top, ['worktree', 'add', '-b', branch, exportDir, head]);
        reporter.log(`Made ${branch} from ${mainBranch} in a throwaway worktree at ${exportDir}`);
    }
    try {
        const target = join(exportDir, fullPath);
        await rm(target, { recursive: true, force: true });
        await writeSkill(dirname(target), { ...spec.skill, folderName: basename(target) }, 0o644);
        await git(exportDir, ['add', '-A', '--', fullPath]);
        const changed = !(await succeeds(exportDir, [
            'diff',
            '--cached',
            '--quiet',
            '--',
            fullPath,
        ]));
        if (changed) {
            const message = `${existing.files.length > 0 ? 'Update' : 'Add'} skill ${spec.skill.name} from Landed`;
            const named = (await git(exportDir, ['config', 'user.email']).catch(() => '')) !== '';
            const identity = named
                ? []
                : ['-c', 'user.name=Landed', '-c', 'user.email=landed@localhost'];
            await git(exportDir, [...identity, 'commit', '--no-verify', '--quiet', '-m', message]);
            reporter.log(`Committed "${message}"`);
        } else {
            reporter.log(`${branch} already has this skill: nothing to commit`);
        }
        const commit = await git(exportDir, ['rev-parse', 'HEAD']);
        let pushed = false;
        let pr: SkillExportResult['pr'] = null;
        if (spec.after !== 'commit') {
            const ahead =
                Number(await git(exportDir, ['rev-list', '--count', `${head}..HEAD`])) || 0;
            if (ahead === 0) {
                reporter.log(
                    `${branch} has nothing that ${mainBranch} does not have: nothing to push`,
                );
            } else {
                const repo: RepoWorktree = {
                    repository,
                    worktree: exportDir,
                    cwd: exportDir,
                    branch,
                };
                const pushSpec = pushSpecOf(spec, existing.files.length > 0);
                const way = await prWayOf(context, pushSpec, exportDir);
                await pushBranch(context, repo, spec.remote);
                pushed = true;
                if (way.kind !== 'none') {
                    const url = await git(exportDir, ['remote', 'get-url', spec.remote]);
                    const github = gitHubRepoOf(url);
                    const opened =
                        way.kind === 'gh'
                            ? await prWithGh(context, repo, github, pushSpec)
                            : await prWithApi(context, repo, github, way.api, pushSpec);
                    pr = { url: opened.url, number: opened.number };
                    reporter.log(`Pull request ${opened.url}`);
                }
            }
        }
        const result: SkillExportResult = {
            ...base,
            dryRun: false,
            commit,
            committed: changed,
            pushed,
            remote: pushed ? spec.remote : null,
            pr,
        };
        return {
            kind: 'finish',
            finish: { output: REPO_JOB_DONE_OUTPUT, data: { export: result } },
        };
    } finally {
        await git(top, ['worktree', 'remove', '--force', exportDir]).catch(() =>
            rm(exportDir, { recursive: true, force: true }),
        );
        await git(top, ['worktree', 'prune']).catch(() => undefined);
        reporter.log(`Removed the throwaway worktree; ${branch} is kept`);
    }
}

/** The Push & PR settings an export pushes and opens its pull request with. */
function pushSpecOf(spec: ExportSkillSpec, update: boolean): PushJobSpec {
    const title = `${update ? 'Update' : 'Add'} skill ${spec.skill.name} from Landed`;
    return {
        repositories: 'all',
        repositoryKeys: [],
        remote: spec.remote,
        openPr: spec.after === 'pr',
        draft: spec.draft,
        title,
        body: `${title}.\n\nThe skill's folder \`${spec.path}\` (SKILL.md and its files), saved from Landed.`,
        tokenSecret: spec.tokenSecret,
    };
}
