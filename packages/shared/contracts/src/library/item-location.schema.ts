import { z } from 'zod';
import { DEFAULT_GITHUB_TOKEN_SECRET } from '../pipeline/pipeline.schema';
import { RepositoryId } from '../project/repository.schema';
import { WorkerId } from '../worker/worker.schema';
import { CLAUDE_MD, InstructionFileName, isNestedClaudeMd } from './instruction.schema';
import { SkillDirName } from './skill-location.schema';
import {
    CommitSha,
    MAX_SKILL_FILES,
    MAX_SKILL_PATH_LENGTH,
    MAX_SKILL_TEXT_LENGTH,
    SkillBlobRef,
} from './skill.schema';

// Skills, agents and instructions where they live, and how Landed changes them there. Each
// lives in one of three places:
//
// - **Landed**: the workspace library (the `skills`, `agents` and `instructions` tables).
// - **Repo**: inside a workspace repository — a skill is `.claude/skills/<folder>/`, an agent
//   `.claude/agents/<name>.md`, an instruction `CLAUDE.md` at the root or
//   `.claude/rules/<name>.md`. Never copied into Landed: indexed from the main branch, read
//   live, and changed only through a pull request from the branch `landed/<kind>-<name>`.
// - **Global**: in `~/.claude` on a worker that opted in — `skills/<folder>/`,
//   `agents/<name>.md` and `CLAUDE.md`. Written only after a person confirmed it, atomically.
//
// A repository is changed by a `writeRepo` job on a worker with a folder of it: the item's
// branch is made from the main branch, or taken where it is (local or on the remote) and a new
// commit added on top (never force-pushed); the whole item is written (every file, executable
// bits, binary files by their bytes from Landed, files that are gone removed), committed,
// pushed, and its pull request opened or updated. Landed keeps one `ItemChange` per item: the
// branch and its pull request's state, read again by `prStatus` jobs on every refresh. A merged
// change makes Landed read the repository's main branch again.
//
//   GET /api/workspaces/:workspaceId/library/index  → 200 LibraryIndex

/** The kinds of library items that live in more than one place. */
export const LocatedKind = z.enum(['skill', 'agent', 'instruction']);
export type LocatedKind = z.infer<typeof LocatedKind>;

/** Where an item lives. */
export const ItemLocation = z.enum(['landed', 'repo', 'global']);
export type ItemLocation = z.infer<typeof ItemLocation>;

/** A Claude Code agent file's name without `.md`: `reviewer`, `Release_Notes`. */
export const AgentFileName = z
    .string()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z0-9._-]+$/)
    .refine((name) => !name.startsWith('.'));
export type AgentFileName = z.infer<typeof AgentFileName>;

/** One item in a repository or `~/.claude`, by kind and name. */
export const ItemKey = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('skill'), name: SkillDirName }),
    z.object({ kind: z.literal('agent'), name: AgentFileName }),
    z.object({ kind: z.literal('instruction'), name: InstructionFileName }),
]);
export type ItemKey = z.infer<typeof ItemKey>;

/** Whether two keys name the same item. */
export const sameItem = (a: ItemKey, b: ItemKey): boolean => a.kind === b.kind && a.name === b.name;

/** Where Claude Code keeps an item in a repository, from its root. */
export function repoPathOf(item: ItemKey): string {
    switch (item.kind) {
        case 'skill':
            return `.claude/skills/${item.name}`;
        case 'agent':
            return `.claude/agents/${item.name}.md`;
        case 'instruction':
            return item.name === CLAUDE_MD || isNestedClaudeMd(item.name)
                ? item.name
                : `.claude/rules/${item.name}.md`;
    }
}

/**
 * Where Claude Code keeps an item in `~/.claude`, from that folder; null for what has no
 * place there (a rule: only `~/.claude/CLAUDE.md` is an instruction there).
 */
export function globalPathOf(item: ItemKey): string | null {
    switch (item.kind) {
        case 'skill':
            return `skills/${item.name}`;
        case 'agent':
            return `agents/${item.name}.md`;
        case 'instruction':
            return item.name === CLAUDE_MD ? CLAUDE_MD : null;
    }
}

/** Whether an item is a folder (a skill) rather than one file. */
export const isFolderItem = (item: Pick<ItemKey, 'kind'>): boolean => item.kind === 'skill';

/** The only branches Landed ever pushes start with this. */
export const LANDED_BRANCH_PREFIX = 'landed/';

/** A branch Landed made: `landed/…`, git-safe. */
export const LandedBranch = z
    .string()
    .max(200)
    .regex(/^landed\/[A-Za-z0-9._/-]+$/)
    .refine(
        (branch) =>
            !branch.includes('..') &&
            !branch.includes('//') &&
            !branch.endsWith('/') &&
            !branch.endsWith('.lock') &&
            !branch.endsWith('.'),
    );
export type LandedBranch = z.infer<typeof LandedBranch>;

/** A name made safe for a branch: letters, digits, `.`, `_` and `-`. */
const branchPart = (name: string): string =>
    name
        .replace(/\.md$/i, '')
        .replace(/[^A-Za-z0-9._-]+/g, '-')
        .replace(/\.{2,}/g, '.')
        .replace(/^[-.]+|[-.]+$/g, '')
        .slice(0, 80) || 'item';

/**
 * The branch an item's changes go on: `landed/skill-<folder>`, `landed/agent-<name>`,
 * `landed/instructions-<name>` (`landed/instructions-CLAUDE` for CLAUDE.md).
 */
export function changeBranchOf(item: ItemKey): string {
    const prefix = item.kind === 'instruction' ? 'instructions' : item.kind;
    return `${LANDED_BRANCH_PREFIX}${prefix}-${branchPart(item.name)}`;
}

/**
 * A file's path inside an item: relative, `/`-separated, no `.` or `..` segment. For a skill,
 * SKILL.md and its other files; for an agent or an instruction, its one file's name.
 */
export const ItemFilePath = z
    .string()
    .min(1)
    .max(MAX_SKILL_PATH_LENGTH)
    .regex(/^(?!\/)(?!.*\/\/)(?!.*\/$)[A-Za-z0-9._ /-]+$/)
    .refine((path) => path.split('/').every((part) => part !== '.' && part !== '..'));

/**
 * One file of an item as it is written: text (`content`), or binary (`blob`, its bytes in
 * Landed's store by SHA-256), and whether it is executable.
 */
export const ItemFile = z.object({
    path: ItemFilePath,
    content: z.string().max(MAX_SKILL_TEXT_LENGTH).default(''),
    executable: z.boolean().default(false),
    blob: SkillBlobRef.nullable().default(null),
});
export type ItemFile = z.infer<typeof ItemFile>;

/** What to write: the whole item, as these files (`files`), or nothing — it is removed (null). */
export const WriteItemSpec = z.object({
    item: ItemKey,
    /** Every file of the item; one for an agent or an instruction. Null removes the item. */
    files: z
        .array(ItemFile)
        .min(1)
        .max(MAX_SKILL_FILES + 1)
        .nullable(),
    /**
     * `writeGlobal` only: write just these files of an item that is already there and keep
     * its other files (a skill's SKILL.md changed, its scripts kept). Off, the whole item is
     * replaced.
     */
    keepOtherFiles: z.boolean().optional(),
});
export type WriteItemSpec = z.infer<typeof WriteItemSpec>;

/** `writeRepo`: an item written on its branch, committed, pushed and its pull request. */
export const WriteRepoSpec = WriteItemSpec.extend({
    /** The commit message, and the pull request's title. */
    title: z.string().trim().min(1).max(200),
    /** The pull request's body. */
    body: z.string().max(5000).default(''),
    /** Open (or update) the pull request; off, the branch is only pushed. */
    openPr: z.boolean().default(true),
    draft: z.boolean().default(false),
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
export type WriteRepoSpec = z.infer<typeof WriteRepoSpec>;

/** A pull request as Landed knows it. */
export const PullRequestRef = z.object({
    url: z.string().max(500),
    number: z.number().int().positive().nullable(),
});
export type PullRequestRef = z.infer<typeof PullRequestRef>;

/** What a `writeRepo` did. */
export const RepoWriteResult = z.object({
    item: ItemKey,
    branch: LandedBranch,
    /** Whether the item is removed on the branch (`files` was null). */
    removed: z.boolean(),
    /** Where the branch started: the main branch, or where it already was. */
    base: z.enum(['main', 'branch']),
    /** The branch's head after the write. */
    commit: CommitSha,
    /** Whether a commit was made (false when the branch already had these files). */
    committed: z.boolean(),
    pushed: z.boolean(),
    pr: PullRequestRef.nullable(),
});
export type RepoWriteResult = z.infer<typeof RepoWriteResult>;

/** `prStatus`: the pull requests of these branches. */
export const PrStatusSpec = z.object({
    branches: z.array(LandedBranch).min(1).max(100),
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
export type PrStatusSpec = z.infer<typeof PrStatusSpec>;

/**
 * A change's state: `pushed` (the branch is pushed, no pull request), `open`, `merged` or
 * `closed` (without merging).
 */
export const ItemChangeState = z.enum(['pushed', 'open', 'merged', 'closed']);
export type ItemChangeState = z.infer<typeof ItemChangeState>;

/** One branch's pull request as a `prStatus` read it; `state` null when it could not tell. */
export const BranchPrStatus = z.object({
    branch: LandedBranch,
    state: ItemChangeState.nullable(),
    pr: PullRequestRef.nullable(),
    error: z.string().max(1000).nullable(),
});
export type BranchPrStatus = z.infer<typeof BranchPrStatus>;

export const PrStatusResult = z.object({ prs: z.array(BranchPrStatus) });
export type PrStatusResult = z.infer<typeof PrStatusResult>;

/**
 * Landed's record of an item changed in a repository through its branch: what the change does
 * (writes the item, or removes it), the branch, its pull request and the pull request's state,
 * the worker that wrote it (where the branch is) and its head.
 */
export const ItemChange = z.object({
    repositoryId: RepositoryId,
    item: ItemKey,
    branch: LandedBranch,
    op: z.enum(['put', 'remove']),
    state: ItemChangeState,
    pr: PullRequestRef.nullable(),
    workerId: WorkerId,
    commit: CommitSha,
    title: z.string(),
    updatedAt: z.iso.datetime(),
});
export type ItemChange = z.infer<typeof ItemChange>;

/** Whether a change is still waiting in its branch: its pull request is open (or none yet). */
export const isPendingChange = (change: Pick<ItemChange, 'state'>): boolean =>
    change.state === 'open' || change.state === 'pushed';

/** What a `writeGlobal` did on the worker's machine. */
export const GlobalWriteResult = z.object({
    item: ItemKey,
    /** Where, as a person reads it: `~/.claude/skills/review`. */
    path: z.string(),
    removed: z.boolean(),
    /** Each file written, as `~/.claude/…`, with its size before (null: new) and after. */
    files: z
        .array(
            z.object({
                path: z.string(),
                beforeBytes: z.number().int().min(0).nullable(),
                afterBytes: z.number().int().min(0),
            }),
        )
        .default([]),
});
export type GlobalWriteResult = z.infer<typeof GlobalWriteResult>;

/** The data keys the item jobs finish with. */
export const GLOBAL_WRITE_DATA = 'globalWrite';
export const REPO_WRITE_DATA = 'repoWrite';
export const PR_STATUS_DATA = 'prStatus';

/**
 * An agent or an instruction file indexed from a repository's main branch or a machine's
 * `~/.claude`, with its text as the scan read it (pages read it again live).
 */
export const IndexedItem = z.object({
    location: z.enum(['repo', 'global']),
    /** The repository's id (Repo) or the worker's (Global). */
    placeId: z.string(),
    item: ItemKey,
    content: z.string(),
    /** Why the scan could not read it (too large, not a file…); null when read. */
    skipped: z.string().nullable(),
    commit: z.string().nullable(),
    scannedAt: z.iso.datetime(),
});
export type IndexedItem = z.infer<typeof IndexedItem>;

/** Where to read one agent or instruction file live. */
export const ReadItemTarget = z.discriminatedUnion('location', [
    z.object({
        location: z.literal('repo'),
        repositoryId: RepositoryId,
        item: ItemKey,
        /** Read from this `landed/*` branch (a change waiting in a pull request). */
        branch: LandedBranch.optional(),
    }),
    z.object({ location: z.literal('global'), workerId: WorkerId, item: ItemKey }),
]);
export type ReadItemTarget = z.infer<typeof ReadItemTarget>;

/** An agent or instruction file as read live: null text when it is not there. */
export const LiveItem = z.object({
    item: ItemKey,
    /** `hortus/.claude/agents/reviewer.md`, `~/.claude/CLAUDE.md`. */
    path: z.string(),
    text: z.string().nullable(),
    commit: z.string().nullable(),
    branch: z.string().nullable(),
});
export type LiveItem = z.infer<typeof LiveItem>;

export const LIVE_ITEM_DATA = 'liveItem';

/** `GET …/library/index`: the changes Landed made in repositories through their branches. */
export const LibraryIndex = z.object({
    changes: z.array(ItemChange),
    /** Repo and Global agents and instructions. */
    items: z.array(IndexedItem).default([]),
});
export type LibraryIndex = z.infer<typeof LibraryIndex>;
