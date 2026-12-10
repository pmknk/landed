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
/** The longest SKILL.md body or extra file, in characters. */
export const MAX_SKILL_TEXT_LENGTH = 100_000;
/** How many extra files a skill may have. */
export const MAX_SKILL_FILES = 50;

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
 * An extra file's path inside the skill folder, e.g. `checklist.md` or `scripts/check.sh`:
 * relative, `/`-separated, no `.` or `..` segment, and never SKILL.md itself.
 */
export const SkillFilePath = z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^(?!\/)(?!.*\/\/)(?!.*\/$)[A-Za-z0-9._ /-]+$/)
    .refine((path) => path.split('/').every((part) => part !== '.' && part !== '..'))
    .refine((path) => path !== SKILL_FILE_NAME);

export const SkillFile = z.object({
    path: SkillFilePath,
    content: z.string().max(MAX_SKILL_TEXT_LENGTH),
});
export type SkillFile = z.infer<typeof SkillFile>;

/** Everything a person sets on a skill. */
export const SkillSettings = z.object({
    name: SkillName,
    folderName: SkillFolderName,
    /** "When to use it": an agent reads it to decide when to use the skill. */
    description: z.string().trim().max(MAX_SKILL_DESCRIPTION_LENGTH),
    invocation: SkillInvocation,
    /** SKILL.md's body, in Markdown, without its frontmatter. */
    body: z.string().max(MAX_SKILL_TEXT_LENGTH),
    /** The extra files, each path once. */
    files: z
        .array(SkillFile)
        .max(MAX_SKILL_FILES)
        .refine((files) => new Set(files.map(({ path }) => path)).size === files.length, {
            params: { reason: 'duplicatePath' },
        }),
});
export type SkillSettings = z.infer<typeof SkillSettings>;

/** One skill of a workspace. */
export const Skill = SkillSettings.extend({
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

/** `POST /api/workspaces/:workspaceId/skills`. */
export const CreateSkillInput = SkillSettings;
export type CreateSkillInput = z.infer<typeof CreateSkillInput>;

/**
 * `PUT /api/workspaces/:workspaceId/skills/:skillId`: every setting, and the version the person
 * edited; a save on any other version is refused with `409`.
 */
export const UpdateSkillInput = SkillSettings.extend({ version: z.number().int().positive() });
export type UpdateSkillInput = z.infer<typeof UpdateSkillInput>;
