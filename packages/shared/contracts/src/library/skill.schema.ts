import { z } from 'zod';

// Skill contracts shared by the web app and the API. A skill is know-how an agent can pick up
// when a task needs it, kept in Claude Code's format: a folder with SKILL.md and extra files.
// Schemas set no messages: every refusal is identified by its zod issue code, path and params.

export const SkillId = z.uuid();
export type SkillId = z.infer<typeof SkillId>;

/** The skill's instructions file, the one file every skill folder has. */
export const SKILL_FILE_NAME = 'SKILL.md';

/** The longest skill name, counted after trimming. */
export const MAX_SKILL_NAME_LENGTH = 64;
/** The longest folder name. */
export const MAX_SKILL_FOLDER_LENGTH = 64;
/** The longest "when to use it", counted after trimming. */
export const MAX_SKILL_DESCRIPTION_LENGTH = 1024;
/** The longest SKILL.md body or extra text file, in characters (about 1 MB). */
export const MAX_SKILL_TEXT_LENGTH = 1_000_000;
/** How many extra files a skill may have. */
export const MAX_SKILL_FILES = 300;
/** The largest binary file of a skill, in bytes. */
export const MAX_SKILL_BINARY_BYTES = 5 * 1024 * 1024;
/** What one skill may hold in all (SKILL.md, text and binary files), in bytes. */
export const MAX_SKILL_TOTAL_BYTES = 20 * 1024 * 1024;
/** The longest extra front matter of a skill. */
export const MAX_SKILL_EXTRA_FRONTMATTER_LENGTH = 10_000;
/** The longest path of a file inside a skill folder. */
export const MAX_SKILL_PATH_LENGTH = 300;

export const SkillName = z.string().trim().min(1).max(MAX_SKILL_NAME_LENGTH);

/** The skill's folder name: lower-case letters, digits and hyphens; unique in the workspace. */
export const SkillFolderName = z
    .string()
    .trim()
    .min(1)
    .max(MAX_SKILL_FOLDER_LENGTH)
    .regex(/^[a-z0-9-]+$/);
export type SkillFolderName = z.infer<typeof SkillFolderName>;

/** Who can use the skill: agents pick it by its description, or only steps that name it. */
export const SkillInvocation = z.enum(['auto', 'explicit']);
export type SkillInvocation = z.infer<typeof SkillInvocation>;

/**
 * An extra file's path inside the skill folder, e.g. `checklist.md`, `scripts/check.sh` or
 * `reference/api/errors.md` (folders nest): relative, `/`-separated, no `.` or `..` segment,
 * and never SKILL.md itself.
 */
export const SkillFilePath = z
    .string()
    .trim()
    .min(1)
    .max(MAX_SKILL_PATH_LENGTH)
    .regex(/^(?!\/)(?!.*\/\/)(?!.*\/$)[A-Za-z0-9._ /-]+$/)
    .refine((path) => path.split('/').every((part) => part !== '.' && part !== '..'))
    .refine((path) => path !== SKILL_FILE_NAME);

/** A binary file's bytes, by their SHA-256 in hex: stored once per workspace. */
export const SkillBlobSha = z.string().regex(/^[0-9a-f]{64}$/);
export type SkillBlobSha = z.infer<typeof SkillBlobSha>;

/** Where a binary file's bytes are (`POST …/skills/blobs` answers it) and how many there are. */
export const SkillBlobRef = z.object({
    sha256: SkillBlobSha,
    size: z.number().int().min(0).max(MAX_SKILL_BINARY_BYTES),
});
export type SkillBlobRef = z.infer<typeof SkillBlobRef>;

/**
 * One extra file of the skill folder: a text file (`content`), or a binary one (`blob`, its
 * bytes stored apart, `content` empty), and whether it is executable (a script the agent runs;
 * kept as the file's mode in runs, exports and copies).
 */
export const SkillFile = z.object({
    path: SkillFilePath,
    content: z.string().max(MAX_SKILL_TEXT_LENGTH).default(''),
    executable: z.boolean().default(false),
    /** Set for a binary file: its bytes are not text. */
    blob: SkillBlobRef.nullable().default(null),
});
export type SkillFile = z.infer<typeof SkillFile>;

/** A text's size in bytes, as UTF-8 (a lone surrogate counts as the 3 bytes of U+FFFD). */
export function utf8Bytes(text: string): number {
    let bytes = 0;
    for (const char of text) {
        const code = char.codePointAt(0) ?? 0;
        bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    }
    return bytes;
}

/** A file's size in bytes: its blob's, or its text's as UTF-8. */
export const skillFileBytes = (file: Pick<SkillFile, 'content' | 'blob'>): number =>
    file.blob === null ? utf8Bytes(file.content) : file.blob.size;

/** What a skill holds in all, in bytes: SKILL.md's body and every file. */
export const skillTotalBytes = (skill: {
    readonly body: string;
    readonly files: readonly Pick<SkillFile, 'content' | 'blob'>[];
}): number =>
    utf8Bytes(skill.body) + skill.files.reduce((sum, file) => sum + skillFileBytes(file), 0);

/** Paths where one is a file and another goes inside it as a folder (`a` and `a/b`). */
export function conflictingSkillPaths(paths: readonly string[]): string[] {
    const files = new Set(paths);
    return paths.filter((path) => {
        const parts = path.split('/');
        return parts.slice(1).some((_, index) => files.has(parts.slice(0, index + 1).join('/')));
    });
}

/** Everything a person sets on a skill, before the check of its total size. */
export const SkillSettingsShape = z.object({
    name: SkillName,
    folderName: SkillFolderName,
    /** "When to use it": an agent reads it to decide when to use the skill. */
    description: z.string().trim().max(MAX_SKILL_DESCRIPTION_LENGTH),
    invocation: SkillInvocation,
    /** SKILL.md's body, in Markdown, without its frontmatter. */
    body: z.string().max(MAX_SKILL_TEXT_LENGTH),
    /**
     * More front matter lines than name, description and invocation, as YAML text (e.g. a test
     * environment's `kind: test-environment`, `url`, `db_changes`, `secrets`); empty for none.
     */
    extraFrontmatter: z.string().max(MAX_SKILL_EXTRA_FRONTMATTER_LENGTH).default(''),
    /** The extra files, each path once. */
    files: z
        .array(SkillFile)
        .max(MAX_SKILL_FILES)
        .refine((files) => new Set(files.map(({ path }) => path)).size === files.length, {
            params: { reason: 'duplicatePath' },
        })
        .refine((files) => conflictingSkillPaths(files.map(({ path }) => path)).length === 0, {
            params: { reason: 'pathConflict' },
        }),
});

/** Refuses a skill that holds more than `MAX_SKILL_TOTAL_BYTES` in all. */
function checkSkillTotal(
    skill: { readonly body: string; readonly files: readonly SkillFile[] },
    ctx: z.RefinementCtx,
): void {
    if (skillTotalBytes(skill) > MAX_SKILL_TOTAL_BYTES) {
        ctx.addIssue({
            code: 'custom',
            path: ['files'],
            params: { reason: 'tooLarge', maximum: MAX_SKILL_TOTAL_BYTES },
        });
    }
}

/** Everything a person sets on a skill. */
export const SkillSettings = SkillSettingsShape.superRefine(checkSkillTotal);
export type SkillSettings = z.infer<typeof SkillSettings>;

/** A Git commit's full or abbreviated id. */
export const CommitSha = z.string().regex(/^[0-9a-f]{7,64}$/);

/**
 * A path inside a repository's folder, e.g. `.claude/skills/review`: relative, `/`-separated,
 * no `.` or `..` segment, no leading or trailing `/`.
 */
export const RepositoryPath = z
    .string()
    .trim()
    .min(1)
    .max(300)
    .regex(/^(?!\/)(?!.*\/\/)(?!.*\/$)[A-Za-z0-9._ /-]+$/)
    .refine((path) => path.split('/').every((part) => part !== '.' && part !== '..'))
    .refine((path) => path.split('/')[0] !== '.git');

/** One skill of a workspace. */
export const Skill = SkillSettingsShape.extend({
    id: SkillId,
    /** Starts at 1 and goes up by one on every save. */
    version: z.number().int().positive(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
});
export type Skill = z.infer<typeof Skill>;

/** `GET /api/workspaces/:workspaceId/skills`, by name. */
export const SkillList = z.object({ skills: z.array(Skill) });
export type SkillList = z.infer<typeof SkillList>;

/** `POST /api/workspaces/:workspaceId/skills/blobs`: a binary file's bytes, in base64. */
export const UploadSkillBlobInput = z.object({
    data: z.base64().max(Math.ceil(MAX_SKILL_BINARY_BYTES / 3) * 4),
});
export type UploadSkillBlobInput = z.infer<typeof UploadSkillBlobInput>;

/** `POST /api/workspaces/:workspaceId/skills`. */
export const CreateSkillInput = SkillSettings;
export type CreateSkillInput = z.infer<typeof CreateSkillInput>;

/**
 * `PUT /api/workspaces/:workspaceId/skills/:skillId`: every setting, and the version the person
 * edited; a save on any other version is refused with `409`.
 */
export const UpdateSkillInput = SkillSettingsShape.extend({
    version: z.number().int().positive(),
}).superRefine(checkSkillTotal);
export type UpdateSkillInput = z.infer<typeof UpdateSkillInput>;
