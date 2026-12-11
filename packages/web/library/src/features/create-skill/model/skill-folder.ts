import { SKILL_FILE_NAME, SkillInvocation, type CreateSkillInput } from '@landed/contracts';
import { isScript } from '../../../entities/skill';
import { parseSkillMarkdown } from '../../../shared/lib/skill-frontmatter';
import { freeName, slugOf } from '../../../shared/lib/slug';
import type { TextFile } from '../../../shared/lib/text-files';

/** A folder the person chose, read in the browser. */
export interface SkillFolder {
    /** The folder's own name. */
    readonly name: string;
    /** Every text file in it, SKILL.md included, by path. */
    readonly files: readonly TextFile[];
    /** The files left out as not text. */
    readonly skipped: readonly string[];
}

/** SKILL.md at the folder's top; undefined when the folder has none. */
export const skillFileOf = (folder: SkillFolder): TextFile | undefined =>
    folder.files.find(({ path }) => path === SKILL_FILE_NAME);

/** The folder's scripts: files under `scripts/` or with a script's extension. */
export const scriptsOf = (folder: SkillFolder): string[] =>
    folder.files.map(({ path }) => path).filter(isScript);

/**
 * The skill a folder makes: its name and "when to use it" from SKILL.md's frontmatter (else the
 * folder's name and nothing), only steps that name it when the frontmatter disables model
 * invocation, SKILL.md's body, and every other file. Its folder name is the folder's, made a
 * slug and numbered when the workspace has it already. Undefined without SKILL.md.
 */
export function skillFromFolder(
    folder: SkillFolder,
    takenFolders: ReadonlySet<string>,
): CreateSkillInput | undefined {
    const skillFile = skillFileOf(folder);
    if (!skillFile) return undefined;
    const markdown = parseSkillMarkdown(skillFile.content);
    const base = slugOf(markdown.name ?? folder.name) || 'skill';
    return {
        name: markdown.name ?? folder.name,
        folderName: freeName(slugOf(folder.name) || base, takenFolders),
        description: markdown.description ?? '',
        invocation: markdown.explicitOnly
            ? SkillInvocation.enum.explicit
            : SkillInvocation.enum.auto,
        body: markdown.body,
        files: folder.files
            .filter(({ path }) => path !== SKILL_FILE_NAME)
            .map(({ path, content }) => ({ path, content })),
        source: null,
    };
}
