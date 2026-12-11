import { z } from 'zod';
import { CommitSha, RepositoryPath, SkillSettings } from '../library/skill.schema';
import { DEFAULT_GITHUB_TOKEN_SECRET } from '../pipeline/pipeline.schema';

// Skills and agents to and from a workspace repository, as test-run-style worker jobs on the
// worker the person picks (it must have a folder of the repository):
//
// - `scanRepo` reads `<folder>/.claude/skills/*/SKILL.md` with each skill's other files, and
//   `<folder>/.claude/agents/*.md`, from the repository's main branch as committed
//   (`git ls-tree` / `git show <main>:<path>`): uncommitted changes and other branches are
//   never read. Text files only, each at most `MAX_SCAN_FILE_BYTES`, at most
//   `MAX_SCAN_SKILL_BYTES` per skill; what is left out is listed with why. It finishes with
//   `data.scan`, a `RepoScan`.
// - `exportSkill` writes a skill's folder to a throwaway worktree on the branch
//   `landed/skill-<folder>` made from the main branch, commits that folder only, and may push
//   that branch alone and open or update its pull request. A dry run first returns the files
//   the path already has on the main branch. It finishes with `data.export`, a
//   `SkillExportResult`.
//
// Only an Owner or an Admin may start either.

/** A scanned file larger than this is left out, in bytes. */
export const MAX_SCAN_FILE_BYTES = 256 * 1024;
/** What one scanned skill may hold in all, in bytes; files past it are left out. */
export const MAX_SCAN_SKILL_BYTES = 2 * 1024 * 1024;

/** Where Claude Code keeps a repository's skills and agents. */
export const REPO_SKILLS_DIR = '.claude/skills';
export const REPO_AGENTS_DIR = '.claude/agents';

/** The branch "Save to repository" commits a skill on. */
export const exportBranchOf = (folderName: string): string => `landed/skill-${folderName}`;

/**
 * Why a file was left out: larger than `MAX_SCAN_FILE_BYTES` (`tooLarge`), not text
 * (`binary`), longer than a skill file may be (`tooLong`), past the skill's total
 * (`totalCap`) or its number of files (`tooMany`), a path Landed cannot keep (`badPath`), or a
 * symbolic link or submodule (`notAFile`).
 */
export const ScanSkipReason = z.enum([
    'tooLarge',
    'binary',
    'tooLong',
    'totalCap',
    'tooMany',
    'badPath',
    'notAFile',
]);
export type ScanSkipReason = z.infer<typeof ScanSkipReason>;

export const ScannedFile = z.object({ path: z.string(), content: z.string() });
export type ScannedFile = z.infer<typeof ScannedFile>;

export const SkippedFile = z.object({ path: z.string(), reason: ScanSkipReason });
export type SkippedFile = z.infer<typeof SkippedFile>;

/** One skill folder found on the main branch. */
export const ScannedSkill = z.object({
    /** From the repository's folder: `.claude/skills/review`. */
    path: z.string(),
    /** The folder's name: `review`. */
    folder: z.string(),
    /** The last commit on the main branch that changed the folder. */
    commit: CommitSha,
    /** Its files by path inside the folder, SKILL.md first; SKILL.md is missing when skipped. */
    files: z.array(ScannedFile),
    skipped: z.array(SkippedFile),
});
export type ScannedSkill = z.infer<typeof ScannedSkill>;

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

/** What a scan found on the repository's main branch. */
export const RepoScan = z.object({
    repositoryKey: z.string(),
    mainBranch: z.string(),
    /** The main branch's commit that was read. */
    headCommit: CommitSha,
    skills: z.array(ScannedSkill),
    agents: z.array(ScannedAgent),
});
export type RepoScan = z.infer<typeof RepoScan>;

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

/** The output both jobs finish with. */
export const REPO_JOB_DONE_OUTPUT = 'done';
