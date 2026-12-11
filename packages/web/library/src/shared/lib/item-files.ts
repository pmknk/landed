import {
    SKILL_FILE_NAME,
    skillFolderFiles,
    type ItemFile,
    type LiveSkill,
    type SkillFile,
    type SkillSettings,
} from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';
import { bytesOf, skillFileOfPicked } from './skill-files';

// A skill folder as the files a write sends to a repository or a machine: SKILL.md first,
// then every other file — text as it is, binary files by their bytes in Landed's store,
// executable files kept executable.

/** A Landed skill's folder: SKILL.md written with its frontmatter, then its files. */
export function itemFilesOfSkill(
    skill: Pick<
        SkillSettings,
        'folderName' | 'name' | 'description' | 'invocation' | 'body' | 'files'
    >,
): ItemFile[] {
    return skillFolderFiles(skill).map(({ path, content, executable, blob }) => ({
        path,
        content,
        executable,
        blob,
    }));
}

/** A folder as edited raw: SKILL.md's whole text (frontmatter kept as written), then its files. */
export function itemFilesOfRaw(skillMd: string, files: readonly SkillFile[]): ItemFile[] {
    return [
        { path: SKILL_FILE_NAME, content: skillMd, executable: false, blob: null },
        ...files.map(({ path, content, executable, blob }) => ({
            path,
            content: blob === null ? content : '',
            executable,
            blob,
        })),
    ];
}

/** A folder read live, raw: SKILL.md's text, and its other files with binary ones uploaded. */
export async function rawFolderOfLive(
    api: ApiClient,
    workspaceId: string,
    live: LiveSkill,
): Promise<{ skillMd: string; files: SkillFile[] }> {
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
    const skillMd = live.files.find(({ path }) => path === SKILL_FILE_NAME)?.text ?? '';
    return { skillMd, files };
}

/** A folder read live as the files a write sends (binary files uploaded to Landed first). */
export async function itemFilesOfLive(
    api: ApiClient,
    workspaceId: string,
    live: LiveSkill,
): Promise<ItemFile[]> {
    const { skillMd, files } = await rawFolderOfLive(api, workspaceId, live);
    return itemFilesOfRaw(skillMd, files);
}
