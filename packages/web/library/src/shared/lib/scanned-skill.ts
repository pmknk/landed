import {
    SKILL_FILE_NAME,
    SkillInvocation,
    type CreateSkillInput,
    type ScannedSkill,
    type SkillSettings,
} from '@landed/contracts';
import { parseSkillMarkdown } from './skill-frontmatter';
import { freeName, slugOf } from './slug';

/**
 * The settings a skill folder from a repository makes, as a folder import does: name and
 * "when to use it" from SKILL.md's frontmatter (else the folder's name), only steps that name
 * it when model invocation is disabled, the body and the other files. Its folder name is the
 * folder's, numbered when the workspace has it already. Undefined without a readable SKILL.md.
 */
export function settingsOfScannedSkill(
    scanned: ScannedSkill,
    takenFolders: ReadonlySet<string>,
): SkillSettings | undefined {
    const skillFile = scanned.files.find(({ path }) => path === SKILL_FILE_NAME);
    if (skillFile === undefined) return undefined;
    const markdown = parseSkillMarkdown(skillFile.content);
    return {
        name: (markdown.name ?? scanned.folder).slice(0, 64),
        folderName: freeName(slugOf(scanned.folder) || 'skill', takenFolders),
        description: (markdown.description ?? '').slice(0, 1024),
        invocation: markdown.explicitOnly
            ? SkillInvocation.enum.explicit
            : SkillInvocation.enum.auto,
        body: markdown.body,
        files: scanned.files
            .filter(({ path }) => path !== SKILL_FILE_NAME)
            .map(({ path, content }) => ({ path, content })),
    };
}

/** A new skill from a scanned folder: a copy, or linked to the repository at its commit. */
export function createInputOfScannedSkill(
    scanned: ScannedSkill,
    takenFolders: ReadonlySet<string>,
    link: { readonly repositoryId: string } | null,
): CreateSkillInput | undefined {
    const settings = settingsOfScannedSkill(scanned, takenFolders);
    if (settings === undefined) return undefined;
    return {
        ...settings,
        source:
            link === null
                ? null
                : {
                      kind: 'repository',
                      repositoryId: link.repositoryId,
                      path: scanned.path,
                      commit: scanned.commit,
                  },
    };
}

/** Whether a scanned folder has scripts: files under `scripts/` or with a script extension. */
export function scannedScripts(scanned: ScannedSkill, isScript: (path: string) => boolean) {
    return scanned.files.map(({ path }) => path).filter(isScript);
}
