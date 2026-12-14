import { z } from 'zod';
import { TestEnvironment } from '../testing/test-environment';
import { RepositoryId } from '../project/repository.schema';
import { WorkerId } from '../worker/worker.schema';
import { CommitSha, MAX_SKILL_PATH_LENGTH, SkillId, SkillInvocation } from './skill.schema';

// Where a skill lives. Landed is one control panel over every place a skill is kept; it never
// copies a repository's or a machine's skills:
//
// - **Landed** (a workspace skill): kept in Landed's database; every run of an agent that
//   lists it gets it.
// - **Repo** · `<repoKey>`: the folder `.claude/skills/<folder>/` of a workspace repository.
//   Landed keeps only an index row (name, description, files with their sizes) read from the
//   main branch by a `scanRepo` job. A run gets it only when its step works in that
//   repository, read from the ticket's branch.
// - **Global** · `<worker>`: `~/.claude/skills/<folder>/` on a worker's machine, indexed by a
//   `scanGlobal` job only when the worker opted in. Never used by Landed's runs: it serves
//   that machine's own Claude Code.
//
// A Repo or Global skill's files are read live, through a `readSkill` job on a worker that
// has them, only when a person opens it.
//
//   GET  /api/workspaces/:workspaceId/skills/index          → 200 SkillIndex
//   POST /api/workspaces/:workspaceId/skills/index/refresh  RefreshSkillIndexInput
//                                                           → 200 SkillIndexRefresh

/** Where a skill lives. */
export const SkillLocationKind = z.enum(['landed', 'repo', 'global']);
export type SkillLocationKind = z.infer<typeof SkillLocationKind>;

/**
 * A skill folder's name in a repository or on a machine: Claude Code's folder, as it is
 * (`review`, `Release_Notes`), one path segment.
 */
export const SkillDirName = z
    .string()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z0-9._ -]+$/)
    .refine((name) => name !== '.' && name !== '..' && !name.startsWith('.'));
export type SkillDirName = z.infer<typeof SkillDirName>;

/**
 * Why a file was left out of a scan or a read: larger than a file may be (`tooLarge`), not
 * text where only text is taken (`binary`), longer than a skill file may be (`tooLong`), past
 * the skill's total (`totalCap`) or its number of files (`tooMany`), a path Landed cannot keep
 * (`badPath`), or a symbolic link or submodule (`notAFile`).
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

export const SkippedFile = z.object({ path: z.string(), reason: ScanSkipReason });
export type SkippedFile = z.infer<typeof SkippedFile>;

/** One file of an indexed skill: metadata only, never its content. */
export const SkillIndexFile = z.object({
    /** Inside the skill folder; `SKILL.md` too. */
    path: z.string().min(1).max(MAX_SKILL_PATH_LENGTH),
    size: z.number().int().min(0),
    binary: z.boolean(),
    executable: z.boolean(),
});
export type SkillIndexFile = z.infer<typeof SkillIndexFile>;

/** What every index row tells of a skill, read from its SKILL.md. */
const indexed = {
    folder: SkillDirName,
    /** SKILL.md's `name`, else the folder's. */
    name: z.string().max(200),
    description: z.string().max(2000),
    invocation: SkillInvocation,
    files: z.array(SkillIndexFile).max(2000),
    /** What the scan left out, and why. */
    skipped: z.array(SkippedFile).max(2000).default([]),
    /** The test environment SKILL.md describes (`kind: test-environment`); null otherwise. */
    environment: TestEnvironment.nullable().default(null),
    scannedAt: z.iso.datetime(),
};

/** A Repo skill: a repository's `.claude/skills/<folder>/`, as its main branch has it. */
export const RepoSkill = z.object({
    repositoryId: RepositoryId,
    ...indexed,
    /** The last commit on the main branch that changed the folder. */
    commit: CommitSha,
});
export type RepoSkill = z.infer<typeof RepoSkill>;

/** A Global skill: `~/.claude/skills/<folder>/` on a worker that opted in. */
export const GlobalSkill = z.object({
    workerId: WorkerId,
    ...indexed,
});
export type GlobalSkill = z.infer<typeof GlobalSkill>;

/** `GET …/skills/index`: every Repo and Global skill Landed knows of. */
export const SkillIndex = z.object({
    repo: z.array(RepoSkill),
    global: z.array(GlobalSkill),
});
export type SkillIndex = z.infer<typeof SkillIndex>;

/**
 * `POST …/skills/index/refresh`: reads the index again — one repository's (`repositoryId`),
 * one worker's machine (`workerId`), or everything when both are left out. Each repository is
 * read on an online worker with a folder of it; each machine only when its worker is online
 * and opted in.
 */
export const RefreshSkillIndexInput = z.object({
    repositoryId: RepositoryId.optional(),
    workerId: WorkerId.optional(),
});
export type RefreshSkillIndexInput = z.infer<typeof RefreshSkillIndexInput>;

/** What a refresh started: a scan per test run, and what no online worker could read. */
export const SkillIndexRefresh = z.object({
    testRunIds: z.array(z.uuid()),
    /** Repositories with no online worker that has a folder of them. */
    unreachableRepositoryIds: z.array(RepositoryId),
    /** Opted-in workers that are not online. */
    unreachableWorkerIds: z.array(WorkerId),
});
export type SkillIndexRefresh = z.infer<typeof SkillIndexRefresh>;

/**
 * One of an agent's skills: a Landed skill by id, or a Repo skill by repository and folder (a
 * run gets it only when its step works in that repository). Global skills cannot be assigned.
 */
export const SkillRef = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('landed'), skillId: SkillId }),
    z.object({ kind: z.literal('repo'), repositoryId: RepositoryId, folder: SkillDirName }),
]);
export type SkillRef = z.infer<typeof SkillRef>;

/** Whether two references name the same skill. */
export function sameSkillRef(a: SkillRef, b: SkillRef): boolean {
    if (a.kind === 'landed' && b.kind === 'landed') return a.skillId === b.skillId;
    if (a.kind === 'repo' && b.kind === 'repo') {
        return a.repositoryId === b.repositoryId && a.folder === b.folder;
    }
    return false;
}

/** A Repo or Global skill to read live: where, and which folder. */
export const ReadSkillTarget = z.discriminatedUnion('location', [
    z.object({
        location: z.literal(SkillLocationKind.enum.repo),
        repositoryId: RepositoryId,
        folder: SkillDirName,
        /**
         * A branch Landed made (`landed/skill-<folder>`) to read instead of the main branch:
         * the version waiting in a pull request.
         */
        branch: z
            .string()
            .max(200)
            .regex(/^landed\/[A-Za-z0-9._/-]+$/)
            .refine((branch) => !branch.includes('..'))
            .optional(),
    }),
    z.object({
        location: z.literal(SkillLocationKind.enum.global),
        workerId: WorkerId,
        folder: SkillDirName,
    }),
]);
export type ReadSkillTarget = z.infer<typeof ReadSkillTarget>;

/** One file of a skill read live: text, or base64 for a binary file. */
export const LiveSkillFile = z.object({
    path: z.string(),
    size: z.number().int().min(0),
    executable: z.boolean(),
    /** The text of a text file; null for a binary one. */
    text: z.string().nullable(),
    /** A binary file's bytes in base64; null for text. */
    base64: z.string().nullable(),
});
export type LiveSkillFile = z.infer<typeof LiveSkillFile>;

/** A skill folder as a `readSkill` job read it, SKILL.md first. */
export const LiveSkill = z.object({
    folder: z.string(),
    /** The commit it was read at (a Repo skill: the main branch's); null for a Global skill. */
    commit: CommitSha.nullable(),
    /** The branch it was read from; null for a Global skill. */
    branch: z.string().nullable(),
    files: z.array(LiveSkillFile),
    skipped: z.array(SkippedFile),
});
export type LiveSkill = z.infer<typeof LiveSkill>;

/** The data key a `readSkill` job finishes with. */
export const LIVE_SKILL_DATA = 'skill';
/** The data key a `scanGlobal` job finishes with. */
export const GLOBAL_SCAN_DATA = 'globalScan';
/** The data key a `scanRepo` job finishes with. */
export const REPO_SCAN_DATA = 'scan';

/** Where Claude Code keeps a person's own skills, from their home folder. */
export const GLOBAL_SKILLS_DIR = '.claude/skills';

/** A text file larger than this is left out of a scan, a read or a copy, in bytes. */
export const MAX_SCAN_TEXT_BYTES = 1024 * 1024;
/** A binary file larger than this is left out, in bytes. */
export const MAX_SCAN_BINARY_BYTES = 5 * 1024 * 1024;
/** What one skill may hold in all, in bytes; files past it are left out. */
export const MAX_SCAN_SKILL_BYTES = 20 * 1024 * 1024;
