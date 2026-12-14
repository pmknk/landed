import {
    parseSkillMarkdown,
    SKILL_FILE_NAME,
    SkillInvocation,
    type CreateSkillInput,
    type LiveSkill,
    type SkillFile,
} from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';
import { bytesOf, skillFileOfPicked } from '../../../shared/lib/skill-files';
import { freeName, slugOf } from '../../../shared/lib/slug';

/**
 * The Landed skill a folder read live makes: name and "when to use it" from SKILL.md's
 * frontmatter (else the folder's name), the body, and every other file — text as it is, binary
 * files sent to Landed by their bytes, executable files kept executable. Its folder name is
 * the folder's, made a slug and numbered when the workspace has it already. Undefined without
 * a readable SKILL.md.
 */
export async function createInputOfLiveSkill(
    api: ApiClient,
    workspaceId: string,
    live: LiveSkill,
    takenFolders: ReadonlySet<string>,
): Promise<CreateSkillInput | undefined> {
    const skillFile = live.files.find(({ path }) => path === SKILL_FILE_NAME);
    if (skillFile?.text == null) return undefined;
    const markdown = parseSkillMarkdown(skillFile.text);
    const files: SkillFile[] = [];
    for (const file of live.files) {
        if (file.path === SKILL_FILE_NAME) continue;
        files.push(
            await skillFileOfPicked(api, workspaceId, {
                path: file.path,
                text: file.text,
                bytes: file.base64 === null ? new Uint8Array() : bytesOf(file.base64),
                executable: file.executable,
            }),
        );
    }
    return {
        name: (markdown.name ?? live.folder).slice(0, 64),
        folderName: freeName(slugOf(live.folder) || 'skill', takenFolders),
        description: (markdown.description ?? '').slice(0, 1024),
        invocation: markdown.explicitOnly
            ? SkillInvocation.enum.explicit
            : SkillInvocation.enum.auto,
        body: markdown.body,
        extraFrontmatter: markdown.extraFrontmatter,
        files,
    };
}
