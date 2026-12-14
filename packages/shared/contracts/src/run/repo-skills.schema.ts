import { z } from 'zod';
import { TestEnvironment } from '../testing/test-environment';
import {
    ScanSkipReason,
    SkillDirName,
    SkillIndexFile,
    SkippedFile,
} from '../library/skill-location.schema';
import { CommitSha, RepositoryPath, SkillInvocation, SkillSettings } from '../library/skill.schema';
import { DEFAULT_GITHUB_TOKEN_SECRET } from '../pipeline/pipeline.schema';

// Skills and agents to and from a workspace repository, as test-run-style worker jobs on the
// worker the person picks (it must have a folder of the repository):
//
// - `scanRepo` indexes `<folder>/.claude/skills/*/` (SKILL.md's frontmatter and each file's
//   path, size, kind and mode, never the content) and reads `<folder>/.claude/agents/*.md`,
//   from the repository's main branch as committed (`git ls-tree` / `git show <main>:<path>`):
//   uncommitted changes and other branches are never read. It finishes with `data.scan`, a
//   `RepoScan`, which Landed keeps as the repository's Repo skills.
// - `scanGlobal` indexes `~/.claude/skills/*/` on the worker's machine the same way and
//   finishes with `data.globalScan`, a `GlobalScan`.
// - `readSkill` reads one Repo skill's folder from the main branch, or one Global skill's,
//   with its files' content (text, or base64 for binary files), and finishes with
//   `data.skill`, a `LiveSkill`.
// - `exportSkill` writes a skill's folder to a throwaway worktree on the branch
//   `landed/skill-<folder>` made from the main branch, commits that folder only, and may push
//   that branch alone and open or update its pull request. A dry run first returns the files
//   the path already has on the main branch. It finishes with `data.export`, a
//   `SkillExportResult`.
//
// Only an Owner or an Admin may save a skill; any member may read.

/** An agent file larger than this is left out, in bytes. */
export const MAX_SCAN_FILE_BYTES = 256 * 1024;

/** Where Claude Code keeps a repository's skills and agents. */
export const REPO_SKILLS_DIR = '.claude/skills';
export const REPO_AGENTS_DIR = '.claude/agents';

/** The branch "Save to repository" commits a skill on. */
export const exportBranchOf = (folderName: string): string => `landed/skill-${folderName}`;

export const ScannedFile = z.object({ path: z.string(), content: z.string() });
export type ScannedFile = z.infer<typeof ScannedFile>;

/** One skill folder indexed on the main branch or a machine: metadata only. */
export const ScannedSkill = z.object({
    /** From the repository's folder: `.claude/skills/review`; from home for a Global one. */
    path: z.string(),
    /** The folder's name: `review`. */
    folder: SkillDirName,
    /** SKILL.md's `name`, else the folder's. */
    name: z.string(),
    description: z.string(),
    invocation: SkillInvocation,
    /** Its files by path inside the folder, SKILL.md first. */
    files: z.array(SkillIndexFile),
    skipped: z.array(SkippedFile),
    /** The test environment SKILL.md describes (`kind: test-environment`); null otherwise. */
    environment: TestEnvironment.nullable().default(null),
});
export type ScannedSkill = z.infer<typeof ScannedSkill>;

/** A skill folder of a repository: also the last commit that changed it on the main branch. */
export const ScannedRepoSkill = ScannedSkill.extend({ commit: CommitSha });
export type ScannedRepoSkill = z.infer<typeof ScannedRepoSkill>;

/** One agent file found on the main branch. */
export const ScannedAgent = z.object({
    /** `.claude/agents/reviewer.md`. */
    path: z.string(),
    commit: CommitSha,
    /** Its text; empty when skipped. */
    content: z.string(),
    skipped: ScanSkipReason.nullable(),
});
export type ScannedAgent = z.infer<typeof ScannedAgent>;

/**
 * One agent or instruction file found in a repository or in `~/.claude`: its path there,
 * the last commit that changed it (none on a machine), and its text.
 */
export const ScannedItemFile = z.object({
    /** `.claude/agents/reviewer.md`, `CLAUDE.md`, `.claude/rules/testing.md`, `agents/x.md`. */
    path: z.string(),
    commit: CommitSha.nullable(),
    content: z.string(),
    skipped: ScanSkipReason.nullable(),
});
export type ScannedItemFile = z.infer<typeof ScannedItemFile>;

/** What a scan found on the repository's main branch. */
export const RepoScan = z.object({
    repositoryKey: z.string(),
    mainBranch: z.string(),
    /** The main branch's commit that was read. */
    headCommit: CommitSha,
    skills: z.array(ScannedRepoSkill),
    agents: z.array(ScannedAgent),
    /** `CLAUDE.md` at the root, every `.md` file under `.claude/rules/`, nested `CLAUDE.md` files. */
    instructions: z.array(ScannedItemFile).default([]),
});
export type RepoScan = z.infer<typeof RepoScan>;

/** What a `scanGlobal` found in `~/.claude/skills` on the worker's machine. */
export const GlobalScan = z.object({
    skills: z.array(ScannedSkill),
    /** `~/.claude/agents/*.md`. */
    agents: z.array(ScannedItemFile).default([]),
    /** `~/.claude/CLAUDE.md`, when there is one. */
    instructions: z.array(ScannedItemFile).default([]),
});
export type GlobalScan = z.infer<typeof GlobalScan>;

/** What happens after the commit: nothing more, push the branch, or push and open a PR. */
export const ExportAfter = z.enum(['commit', 'push', 'pr']);
export type ExportAfter = z.infer<typeof ExportAfter>;

/** "Save to repository": the skill as the editor holds it, where, and what then. */
export const ExportSkillSpec = z.object({
    skill: SkillSettings,
    /** The folder to write, from the repository's folder: `.claude/skills/<folder>`. */
    path: RepositoryPath,
    after: ExportAfter,
    /** A pull request opens as a draft. */
    draft: z.boolean().default(true),
    /** Only read what the path has on the main branch; nothing is written. */
    dryRun: z.boolean(),
    remote: z
        .string()
        .regex(/^[A-Za-z0-9._-]+$/)
        .default('origin'),
    tokenSecret: z
        .string()
        .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
        .max(100)
        .default(DEFAULT_GITHUB_TOKEN_SECRET),
});
export type ExportSkillSpec = z.infer<typeof ExportSkillSpec>;

/** What a "Save to repository" did. */
export const SkillExportResult = z.object({
    dryRun: z.boolean(),
    /** The files the path has on the main branch (a dry run reads them); empty when none. */
    existing: z.array(ScannedFile),
    existingSkipped: z.array(SkippedFile).default([]),
    /** `landed/skill-<folder>`. */
    branch: z.string(),
    /** The commit made, or the branch's head when nothing changed; null for a dry run. */
    commit: CommitSha.nullable(),
    /** Whether this save made a commit (false when the branch already had the same files). */
    committed: z.boolean(),
    pushed: z.boolean(),
    remote: z.string().nullable(),
    pr: z.object({ url: z.string(), number: z.number().int().nullable() }).nullable(),
});
export type SkillExportResult = z.infer<typeof SkillExportResult>;

/** The output every repository job finishes with. */
export const REPO_JOB_DONE_OUTPUT = 'done';
