import { execFile } from 'node:child_process';
import { lstat, readdir, readFile, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, posix } from 'node:path';
import { promisify } from 'node:util';
import {
    AgentFileName,
    CLAUDE_MD,
    exportBranchOf,
    GLOBAL_SCAN_DATA,
    globalPathOf,
    LIVE_ITEM_DATA,
    repoPathOf,
    GLOBAL_SKILLS_DIR,
    LIVE_SKILL_DATA,
    MAX_SCAN_FILE_BYTES,
    REPO_AGENTS_DIR,
    REPO_JOB_DONE_OUTPUT,
    REPO_SCAN_DATA,
    REPO_SKILLS_DIR,
    SKILL_FILE_NAME,
    SkillDirName,
    type ExportSkillSpec,
    type GlobalScan,
    type JobRepository,
    type LiveItem,
    type LiveSkill,
    type PushJobSpec,
    type RepoScan,
    type ScannedAgent,
    type ScannedFile,
    type ScannedItemFile,
    type ScannedRepoSkill,
    type ScannedSkill,
    type ScanSkipReason,
    type SkillExportResult,
    type SkippedFile,
    type WorkerJob,
} from '@landed/contracts';
import { childEnv } from '../shared/child-process';
import {
    collectSkill,
    folderEntries,
    isFolder,
    scannedSkillOf,
    textOf,
    writeSkill,
    type CollectedSkill,
    type FolderEntry,
} from './skill-folders';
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

// A repository's skills and agents, read from and written to its main branch, and the skills
// of the worker's own machine.
//
// Scan (`scanRepo`) and live read (`readSkill` of a Repo skill): everything is read from the
// main branch as committed, never from the folder's files, so uncommitted changes and other
// branches never leak in. A scan keeps only metadata (SKILL.md's frontmatter, each file's
// path, size, kind and mode); a live read returns the files' content:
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
//
// The machine's own skills (`scanGlobal`, `readSkill` of a Global skill): `~/.claude/skills/<folder>`
// read from the file system, links inside a skill never followed. Only for a worker whose
// person opted in on the Workers page; Landed's runs never use them.

const exec = promisify(execFile);

/** A file's bytes on a commit (`git show <ref>:<path>`), never trimmed or decoded. */
export async function gitBytes(cwd: string, spec: string): Promise<Buffer> {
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

/** One entry of `git ls-tree --long`. */
interface TreeEntry {
    readonly mode: string;
    readonly type: string;
    readonly size: number;
    /** From the repository's top. */
    readonly path: string;
}

export async function listTree(
    top: string,
    ref: string,
    paths: readonly string[],
): Promise<TreeEntry[]> {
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
export async function repoPlace(repository: JobRepository) {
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

/** A skill folder's entries on a commit, by path inside the folder, read with `git show`. */
function treeFolderEntries(
    top: string,
    ref: string,
    entries: readonly TreeEntry[],
    base: string,
): FolderEntry[] {
    return entries.map((entry) => ({
        path: entry.path.slice(base.length + 1),
        size: entry.size,
        isFile: entry.type === 'blob' && entry.mode !== '120000',
        executable: entry.mode === '100755',
        read: () => gitBytes(top, `${ref}:${entry.path}`),
    }));
}

/**
 * Reads text files of the main branch under one folder, within a skill's limits: what a dry
 * run of "Save to repository" shows; binary files are listed as left out.
 */
async function readFiles(
    top: string,
    ref: string,
    entries: readonly TreeEntry[],
    base: string,
): Promise<{ files: ScannedFile[]; skipped: SkippedFile[] }> {
    const collected = await collectSkill(treeFolderEntries(top, ref, entries, base), true);
    const files: ScannedFile[] = [];
    const skipped: SkippedFile[] = [...collected.skipped];
    for (const file of collected.files) {
        const text = file.bytes === null ? null : textOf(file.bytes);
        if (text === null) skipped.push({ path: file.path, reason: 'binary' });
        else files.push({ path: file.path, content: text });
    }
    return { files, skipped };
}

/** The skill folders under `<prefix>.claude/skills/` on a commit, by folder name. */
function skillFoldersOf(
    entries: readonly TreeEntry[],
    skillsDir: string,
): Map<string, TreeEntry[]> {
    const byFolder = new Map<string, TreeEntry[]>();
    for (const entry of entries) {
        if (!entry.path.startsWith(`${skillsDir}/`)) continue;
        const rest = entry.path.slice(skillsDir.length + 1);
        const slash = rest.indexOf('/');
        if (slash <= 0) continue;
        const folder = rest.slice(0, slash);
        byFolder.set(folder, [...(byFolder.get(folder) ?? []), entry]);
    }
    return byFolder;
}

/** `scanRepo`: the index of the skills, and the agents, on the repository's main branch. */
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

    const skills: ScannedRepoSkill[] = [];
    const byFolder = skillFoldersOf(entries, skillsDir);
    for (const [folder, folderEntries] of [...byFolder].sort(([a], [b]) => a.localeCompare(b))) {
        const base = `${skillsDir}/${folder}`;
        if (!folderEntries.some((entry) => entry.path === `${base}/${SKILL_FILE_NAME}`)) continue;
        if (!SkillDirName.safeParse(folder).success) {
            reporter.log(`Skill folder "${folder}" left out: Landed cannot keep its name`);
            continue;
        }
        const collected = await collectSkill(
            treeFolderEntries(top, head, folderEntries, base),
            false,
        );
        const scanned = scannedSkillOf(folder, `${REPO_SKILLS_DIR}/${folder}`, collected);
        if (scanned === undefined) {
            reporter.log(`Skill ${folder}: no readable SKILL.md, left out`);
            continue;
        }
        const commit = await git(top, ['log', '-1', '--format=%H', head, '--', base]);
        skills.push({ ...scanned, commit: commit || head });
        reporter.log(
            `Skill ${folder}: ${scanned.files.length} files${scanned.skipped.length > 0 ? `, ${scanned.skipped.length} left out (${skippedText(scanned.skipped)})` : ''}`,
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
    const instructions = await repoInstructions(top, head, prefix);
    reporter.log(
        `Found ${skills.length} skills, ${agents.length} agents and ${instructions.length} instruction files`,
    );
    const scan: RepoScan = {
        repositoryKey: repository.key,
        mainBranch,
        headCommit: head,
        skills,
        agents,
        instructions,
    };
    return {
        kind: 'finish',
        finish: { output: REPO_JOB_DONE_OUTPUT, data: { [REPO_SCAN_DATA]: scan } },
    };
}

/** `tooLarge: 2, binary: 1`, as the log says what a scan left out. */
function skippedText(skipped: readonly SkippedFile[]): string {
    const counts = new Map<string, number>();
    for (const { reason } of skipped) counts.set(reason, (counts.get(reason) ?? 0) + 1);
    return [...counts].map(([reason, count]) => `${reason}: ${count}`).join(', ');
}

/** The worker machine's own skills folder: `~/.claude/skills`. */
const globalSkillsDir = (): string => join(homedir(), GLOBAL_SKILLS_DIR);

/** What `~/.claude` on this machine has now: its skill folders, agent files and `CLAUDE.md`. */
export async function scanGlobalItems(log: (line: string) => void): Promise<GlobalScan> {
    const root = globalSkillsDir();
    const skills: ScannedSkill[] = [];
    if (await isFolder(root)) {
        for (const folder of (await readdir(root)).sort()) {
            if (folder.startsWith('.') || !SkillDirName.safeParse(folder).success) continue;
            const dir = join(root, folder);
            if (!(await isFolder(dir))) continue;
            const collected = await collectSkill(await folderEntries(dir), false);
            const scanned = scannedSkillOf(folder, `~/${GLOBAL_SKILLS_DIR}/${folder}`, collected);
            if (scanned === undefined) continue;
            skills.push(scanned);
            log(
                `Skill ${folder}: ${scanned.files.length} files${scanned.skipped.length > 0 ? `, ${scanned.skipped.length} left out (${skippedText(scanned.skipped)})` : ''}`,
            );
        }
    } else {
        log(`~/${GLOBAL_SKILLS_DIR} does not exist on this machine`);
    }
    const { agents, instructions } = await globalItems();
    log(
        `Found ${skills.length} skills in ~/${GLOBAL_SKILLS_DIR}, ${agents.length} agents and ${instructions.length} instruction files in ~/.claude`,
    );
    return { skills, agents, instructions };
}

/** `scanGlobal`: the index of the skill folders in `~/.claude/skills` on this machine. */
export async function runScanGlobal(context: JobContext): Promise<JobOutcome> {
    const { reporter } = context;
    reporter.status("Reading this machine's skills");
    const scan = await scanGlobalItems((line) => reporter.log(line));
    return {
        kind: 'finish',
        finish: { output: REPO_JOB_DONE_OUTPUT, data: { [GLOBAL_SCAN_DATA]: scan } },
    };
}

/** A collected folder as a live read returns it: text as it is, binary files in base64. */
function liveSkillOf(
    folder: string,
    collected: CollectedSkill,
    at: { commit: string | null; branch: string | null },
): LiveSkill {
    return {
        folder,
        commit: at.commit,
        branch: at.branch,
        files: collected.files.map((file) => {
            const bytes = file.bytes ?? new Uint8Array();
            return {
                path: file.path,
                size: file.size,
                executable: file.executable,
                text: file.binary ? null : (textOf(bytes) ?? ''),
                base64: file.binary ? Buffer.from(bytes).toString('base64') : null,
            };
        }),
        skipped: collected.skipped,
    };
}

/**
 * `readSkill`: one Repo skill's folder as the main branch has it, or one Global skill's as this
 * machine has it, with its files' content.
 */
export async function runReadSkill(context: JobContext, job: WorkerJob): Promise<JobOutcome> {
    const target = job.testRun?.readSkill ?? null;
    if (target === null) throw new Error('The job has no skill to read.');
    const { reporter } = context;
    const { folder } = target;
    const finish = (skill: LiveSkill): JobOutcome => ({
        kind: 'finish',
        finish: { output: REPO_JOB_DONE_OUTPUT, data: { [LIVE_SKILL_DATA]: skill } },
    });
    if (target.location === 'global') {
        const dir = join(globalSkillsDir(), folder);
        reporter.status(`Reading ~/${GLOBAL_SKILLS_DIR}/${folder}`);
        if (!(await isFolder(dir))) {
            throw new WorkspaceError(
                `~/${GLOBAL_SKILLS_DIR}/${folder} does not exist on this machine.`,
            );
        }
        const collected = await collectSkill(await folderEntries(dir), true);
        reporter.log(`Read ${collected.files.length} files of ~/${GLOBAL_SKILLS_DIR}/${folder}`);
        return finish(liveSkillOf(folder, collected, { commit: null, branch: null }));
    }
    const repository = job.project?.repositories[0];
    if (repository === undefined) throw new Error('The job has no repository to read.');
    const place = await repoPlace(repository);
    const { top, prefix } = place;
    // The main branch, or a branch Landed made (a change waiting in its pull request).
    const at =
        target.branch === undefined
            ? { head: place.head, branch: place.mainBranch }
            : { head: await branchHead(top, target.branch, repository.key), branch: target.branch };
    const { head } = at;
    const mainBranch = at.branch;
    const base = `${prefix}${REPO_SKILLS_DIR}/${folder}`;
    reporter.status(`Reading ${repository.key}/${REPO_SKILLS_DIR}/${folder} on ${mainBranch}`);
    const entries = await listTree(top, head, [base]);
    if (entries.length === 0) {
        throw new WorkspaceError(
            `${REPO_SKILLS_DIR}/${folder} is not on ${mainBranch} of ${repository.key} any more. Refresh the Skills page.`,
        );
    }
    const collected = await collectSkill(treeFolderEntries(top, head, entries, base), true);
    const commit = (await git(top, ['log', '-1', '--format=%H', head, '--', base])) || head;
    reporter.log(
        `Read ${collected.files.length} files of ${repository.key}/${REPO_SKILLS_DIR}/${folder} at ${mainBranch} (${commit.slice(0, 7)})`,
    );
    return finish(liveSkillOf(folder, collected, { commit, branch: mainBranch }));
}

/**
 * A branch's head in the repository: the local branch, else the remote-tracking one of
 * `origin` (nothing is fetched for a read).
 */
export async function branchHead(top: string, branch: string, key: string): Promise<string> {
    for (const ref of [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`]) {
        const sha = await git(top, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).catch(
            () => '',
        );
        if (sha !== '') return sha;
    }
    throw new WorkspaceError(
        `The branch ${branch} is not in ${key}'s folder on this worker. Open the change from the worker that wrote it.`,
    );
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
        await writeSkill(
            dirname(target),
            { ...spec.skill, folderName: basename(target) },
            'repo',
            (sha256) => context.api.skillBlob(sha256, context.signal),
        );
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

// Agents and instructions (one file each): a repository's `CLAUDE.md` and `.claude/rules/**.md`
// on a commit, a machine's `~/.claude/agents/*.md` and `~/.claude/CLAUDE.md`.

/** One committed file as a scan keeps it: its text, or why it was left out. */
async function scannedTreeFile(
    top: string,
    head: string,
    entry: TreeEntry,
    path: string,
): Promise<ScannedItemFile> {
    const commit = (await git(top, ['log', '-1', '--format=%H', head, '--', entry.path])) || head;
    if (entry.type !== 'blob' || entry.mode === '120000') {
        return { path, commit, content: '', skipped: 'notAFile' };
    }
    if (entry.size > MAX_SCAN_FILE_BYTES) return { path, commit, content: '', skipped: 'tooLarge' };
    const text = textOf(await gitBytes(top, `${head}:${entry.path}`));
    return { path, commit, content: text ?? '', skipped: text === null ? 'binary' : null };
}

/**
 * The instruction files on a commit: `CLAUDE.md` at the folder's root, the rules, and the
 * `CLAUDE.md` of its sub-folders.
 */
async function repoInstructions(
    top: string,
    head: string,
    prefix: string,
): Promise<ScannedItemFile[]> {
    const rulesDir = `${prefix}.claude/rules`;
    const entries = await listTree(top, head, [`${prefix}${CLAUDE_MD}`, rulesDir]);
    const found: ScannedItemFile[] = [];
    for (const entry of entries) {
        if (entry.path === `${prefix}${CLAUDE_MD}`) {
            found.push(await scannedTreeFile(top, head, entry, CLAUDE_MD));
            continue;
        }
        const rest = entry.path.slice(rulesDir.length + 1);
        if (!rest.endsWith('.md') || rest.split('/').some((part) => part.startsWith('.'))) {
            continue;
        }
        found.push(await scannedTreeFile(top, head, entry, `.claude/rules/${rest}`));
    }
    const nested = await nestedClaudeMds(top, head, prefix);
    for (const entry of nested.length > 0 ? await listTree(top, head, nested) : []) {
        found.push(await scannedTreeFile(top, head, entry, entry.path.slice(prefix.length)));
    }
    return found;
}

/** The most nested `CLAUDE.md` files a scan keeps. */
const MAX_NESTED_CLAUDE_MDS = 50;

/**
 * The `CLAUDE.md` files in the folder's sub-folders on a commit (`e2e/CLAUDE.md`), which Claude
 * Code reads when it works there: by path, outside hidden folders and `node_modules`.
 */
async function nestedClaudeMds(top: string, head: string, prefix: string): Promise<string[]> {
    const out = await exec(
        'git',
        [
            'ls-tree',
            '-r',
            '-z',
            '--name-only',
            '--full-tree',
            head,
            ...(prefix ? ['--', prefix] : []),
        ],
        { cwd: top, env: childEnv({ GIT_TERMINAL_PROMPT: '0' }), maxBuffer: 64 * 1024 * 1024 },
    );
    return out.stdout
        .split('\0')
        .filter((path) => {
            if (!path.startsWith(prefix) || !path.endsWith(`/${CLAUDE_MD}`)) return false;
            const parts = path.slice(prefix.length).split('/');
            return parts.every((part) => !part.startsWith('.') && part !== 'node_modules');
        })
        .sort()
        .slice(0, MAX_NESTED_CLAUDE_MDS);
}

/** A file in `~/.claude` as a scan keeps it; a link or anything but a file is left out. */
async function scannedHomeFile(full: string, path: string): Promise<ScannedItemFile | null> {
    const info = await lstat(full).catch(() => null);
    if (info === null) return null;
    if (!info.isFile()) return { path, commit: null, content: '', skipped: 'notAFile' };
    if (info.size > MAX_SCAN_FILE_BYTES) {
        return { path, commit: null, content: '', skipped: 'tooLarge' };
    }
    const text = textOf(new Uint8Array(await readFile(full)));
    return { path, commit: null, content: text ?? '', skipped: text === null ? 'binary' : null };
}

/** `~/.claude/agents/*.md` and `~/.claude/CLAUDE.md` on this machine. */
async function globalItems(): Promise<{
    agents: ScannedItemFile[];
    instructions: ScannedItemFile[];
}> {
    const home = join(homedir(), '.claude');
    const agents: ScannedItemFile[] = [];
    const agentsDir = join(home, 'agents');
    if (await isFolder(agentsDir)) {
        for (const name of (await readdir(agentsDir)).sort()) {
            if (!name.endsWith('.md') || !AgentFileName.safeParse(name.slice(0, -3)).success) {
                continue;
            }
            const file = await scannedHomeFile(join(agentsDir, name), `agents/${name}`);
            if (file !== null) agents.push(file);
        }
    }
    const claudeMd = await scannedHomeFile(join(home, CLAUDE_MD), CLAUDE_MD);
    return { agents, instructions: claudeMd === null ? [] : [claudeMd] };
}

/**
 * `readItem`: one agent or instruction file, live — a repository's main branch (or a
 * `landed/*` branch) as committed, or `~/.claude` on this machine. A file that is not there
 * answers null text.
 */
export async function runReadItem(context: JobContext, job: WorkerJob): Promise<JobOutcome> {
    const target = job.testRun?.readItem ?? null;
    if (target === null) throw new Error('The job has no file to read.');
    const { reporter } = context;
    const finish = (live: LiveItem): JobOutcome => ({
        kind: 'finish',
        finish: { output: REPO_JOB_DONE_OUTPUT, data: { [LIVE_ITEM_DATA]: live } },
    });
    if (target.location === 'global') {
        const path = globalPathOf(target.item);
        if (path === null || path.split('/').includes('..')) {
            throw new WorkspaceError(`${target.item.name} has no place in ~/.claude.`);
        }
        reporter.status(`Reading ~/.claude/${path}`);
        const file = await scannedHomeFile(join(homedir(), '.claude', path), path);
        if (file?.skipped) {
            throw new WorkspaceError(`~/.claude/${path} can't be read (${file.skipped}).`);
        }
        reporter.log(file === null ? `~/.claude/${path} is not there` : `Read ~/.claude/${path}`);
        return finish({
            item: target.item,
            path: `~/.claude/${path}`,
            text: file?.content ?? null,
            commit: null,
            branch: null,
        });
    }
    const repository = job.project?.repositories[0];
    if (repository === undefined) throw new Error('The job has no repository to read.');
    const place = await repoPlace(repository);
    const { top, prefix } = place;
    const at =
        target.branch === undefined
            ? { head: place.head, branch: place.mainBranch }
            : { head: await branchHead(top, target.branch, repository.key), branch: target.branch };
    const relative = repoPathOf(target.item);
    const full = posix.normalize(`${prefix}${relative}`);
    if (full.startsWith('..') || posix.isAbsolute(full)) {
        throw new WorkspaceError(`${relative} is not inside the repository.`);
    }
    reporter.status(`Reading ${repository.key}/${relative} on ${at.branch}`);
    const [entry] = await listTree(top, at.head, [full]);
    const path = `${repository.key}/${relative}`;
    if (entry === undefined || entry.path !== full) {
        reporter.log(`${path} is not on ${at.branch}`);
        return finish({ item: target.item, path, text: null, commit: null, branch: at.branch });
    }
    const file = await scannedTreeFile(top, at.head, entry, relative);
    if (file.skipped !== null) throw new WorkspaceError(`${path} can't be read (${file.skipped}).`);
    reporter.log(`Read ${path} at ${at.branch} (${(file.commit ?? '').slice(0, 7)})`);
    return finish({
        item: target.item,
        path,
        text: file.content,
        commit: file.commit,
        branch: at.branch,
    });
}
