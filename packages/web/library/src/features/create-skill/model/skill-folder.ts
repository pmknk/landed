import { SKILL_FILE_NAME, SkillInvocation, type CreateSkillInput } from '@landed/contracts';
import { isScript } from '../../../entities/skill';
import { parseSkillMarkdown } from '../../../shared/lib/skill-frontmatter';
import type { PickedFile, PickSkip } from '../../../shared/lib/skill-files';
import { freeName, slugOf } from '../../../shared/lib/slug';

/** A folder the person chose, read in the browser. */
export interface SkillFolder {
    /** The folder's own name. */
    readonly name: string;
    /** Every file in it, SKILL.md included, by path: text, or bytes for a binary file. */
    readonly files: readonly PickedFile[];
    /** The files left out, with why. */
    readonly skipped: readonly { readonly path: string; readonly reason: PickSkip }[];
}

/** SKILL.md at the folder's top, when it is text; undefined when the folder has none. */
export const skillFileOf = (folder: SkillFolder): PickedFile | undefined =>
    folder.files.find(({ path, text }) => path === SKILL_FILE_NAME && text !== null);

/** The folder's scripts: executable files, files under `scripts/` or with a script's extension. */
export const scriptsOf = (folder: SkillFolder): string[] =>
    folder.files
        .filter(({ path, executable }) => executable || isScript(path))
        .map(({ path }) => path);

/** A skill a folder makes: its settings, and the other files to send with it. */
export interface FolderSkill {
    readonly settings: Omit<CreateSkillInput, 'files'>;
    readonly files: readonly PickedFile[];
}

/**
 * The skill a folder makes: its name and "when to use it" from SKILL.md's frontmatter (else the
 * folder's name and nothing), only steps that name it when the frontmatter disables model
 * invocation, SKILL.md's body, and every other file (binary ones too). Its folder name is the
 * folder's, made a slug and numbered when the workspace has it already. Undefined without
 * SKILL.md.
 */
export function skillFromFolder(
    folder: SkillFolder,
    takenFolders: ReadonlySet<string>,
): FolderSkill | undefined {
    const skillFile = skillFileOf(folder);
    if (skillFile?.text == null) return undefined;
    const markdown = parseSkillMarkdown(skillFile.text);
    const base = slugOf(markdown.name ?? folder.name) || 'skill';
    return {
        settings: {
            name: markdown.name ?? folder.name,
            folderName: freeName(slugOf(folder.name) || base, takenFolders),
            description: markdown.description ?? '',
            invocation: markdown.explicitOnly
                ? SkillInvocation.enum.explicit
                : SkillInvocation.enum.auto,
            body: markdown.body,
            extraFrontmatter: markdown.extraFrontmatter,
        },
        files: folder.files.filter(({ path }) => path !== SKILL_FILE_NAME),
    };
}
