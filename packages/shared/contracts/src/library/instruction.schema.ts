import { z } from 'zod';
import { RepositoryId } from '../project/repository.schema';

// Instructions: standing guidance an agent works by, in Markdown. A Landed instruction lives
// in the workspace library (name, body, versions); a Repo instruction is a repository's
// `CLAUDE.md` or a rule of its `.claude/rules/`, read from the ticket's branch.
//
//   GET    /api/workspaces/:workspaceId/instructions                 → 200 InstructionList
//   POST   /api/workspaces/:workspaceId/instructions                 → 201 Instruction
//   GET    /api/workspaces/:workspaceId/instructions/:instructionId  → 200 Instruction
//   PUT    /api/workspaces/:workspaceId/instructions/:instructionId  → 200 Instruction | 409
//   DELETE /api/workspaces/:workspaceId/instructions/:instructionId  → 204
//
// An agent attaches instructions by reference. In a run a Landed instruction is added to the
// agent's own instructions; a Repo instruction only when the step works in its repository,
// where Claude Code loads `CLAUDE.md` and `.claude/rules/` itself (the working folder's, and
// each `--add-dir`'s with CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD), so it is checked and
// logged, never added twice.

/** The instruction file at a repository's root, and at `~/.claude/CLAUDE.md`. */
export const CLAUDE_MD = 'CLAUDE.md';

/**
 * Whether an instruction file's name is a `CLAUDE.md` in a repository's sub-folder
 * (`e2e/CLAUDE.md`), which Claude Code reads when it works in that folder. Named by its path.
 */
export const isNestedClaudeMd = (name: string): boolean => name.endsWith(`/${CLAUDE_MD}`);

/**
 * An instruction file in a repository or `~/.claude`: `CLAUDE.md`, a nested `CLAUDE.md` by
 * its path (`e2e/CLAUDE.md`), or a rule of `.claude/rules/` by its path there without `.md`
 * (`testing`, `frontend/react`).
 */
export const InstructionFileName = z
    .string()
    .min(1)
    .max(200)
    .refine(
        (name) =>
            name === CLAUDE_MD ||
            name
                .split('/')
                .every((part) => /^[A-Za-z0-9._-]+$/.test(part) && !part.startsWith('.')),
    );
export type InstructionFileName = z.infer<typeof InstructionFileName>;

export const InstructionId = z.uuid();
export type InstructionId = z.infer<typeof InstructionId>;

/** The longest instruction name. */
export const MAX_INSTRUCTION_NAME_LENGTH = 100;
/** The longest instruction body, in characters. */
export const MAX_INSTRUCTION_BODY_LENGTH = 100_000;

/**
 * An instruction's name, unique in the workspace: a rule file's name without `.md`
 * (`testing`, `api-style`), so it can be written as `.claude/rules/<name>.md`.
 */
export const InstructionName = z
    .string()
    .trim()
    .min(1)
    .max(MAX_INSTRUCTION_NAME_LENGTH)
    .regex(/^[A-Za-z0-9._-]+$/)
    .refine((name) => !name.startsWith('.'));
export type InstructionName = z.infer<typeof InstructionName>;

/** Everything a person sets on an instruction. */
export const InstructionSettings = z.object({
    name: InstructionName,
    /** Its text, in Markdown. */
    body: z.string().max(MAX_INSTRUCTION_BODY_LENGTH),
});
export type InstructionSettings = z.infer<typeof InstructionSettings>;

/** One instruction of a workspace. */
export const Instruction = InstructionSettings.extend({
    id: InstructionId,
    /** Starts at 1 and goes up by one on every save. */
    version: z.number().int().positive(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
});
export type Instruction = z.infer<typeof Instruction>;

/** `GET /api/workspaces/:workspaceId/instructions`, by name. */
export const InstructionList = z.object({ instructions: z.array(Instruction) });
export type InstructionList = z.infer<typeof InstructionList>;

/** `POST /api/workspaces/:workspaceId/instructions`. */
export const CreateInstructionInput = InstructionSettings;
export type CreateInstructionInput = z.infer<typeof CreateInstructionInput>;

/** `PUT …/instructions/:instructionId`: every setting, and the version the person edited. */
export const UpdateInstructionInput = InstructionSettings.extend({
    version: z.number().int().positive(),
});
export type UpdateInstructionInput = z.infer<typeof UpdateInstructionInput>;

/** An instruction an agent attaches: a Landed one by id, a Repo one by repository and file. */
export const InstructionRef = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('landed'), instructionId: InstructionId }),
    z.object({ kind: z.literal('repo'), repositoryId: RepositoryId, name: InstructionFileName }),
]);
export type InstructionRef = z.infer<typeof InstructionRef>;

/** Whether two references name the same instruction. */
export function sameInstructionRef(a: InstructionRef, b: InstructionRef): boolean {
    if (a.kind === 'landed' && b.kind === 'landed') return a.instructionId === b.instructionId;
    if (a.kind === 'repo' && b.kind === 'repo') {
        return a.repositoryId === b.repositoryId && a.name === b.name;
    }
    return false;
}
