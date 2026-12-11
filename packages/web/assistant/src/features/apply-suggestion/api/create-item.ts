import {
    Agent,
    agentDefaults,
    ChatAppliedResult,
    CreateAgentInput,
    CreateSkillInput,
    Skill,
    SkillInvocation,
    skillFolderFiles,
    type AgentModel,
    type ChatItemPlace,
    type ItemFile,
    type SkillRef,
} from '@landed/contracts';
import { agentsPath, skillsPath, writeGlobalItem, writeRepoItem } from '@landed/web-library';
import type { ApiClient } from '@landed/web-shell';
import {
    agentFileNameOf,
    agentFileText,
    agentPathOf,
    ItemPlace,
    skillPathOf,
} from '../model/create-item';

// Makes a suggested skill or agent with the normal APIs: a Landed item with POST skills or
// agents, a repository's with the `writeRepo` job (its Landed branch and a pull request), a
// machine's with the `writeGlobal` job. Each answers what it made, as the suggestion keeps it.

/** The remote and the worker secret a repository write pushes and opens its pull request with. */
const REPO_REMOTE = 'origin';
const REPO_TOKEN_SECRET = 'GITHUB_TOKEN';
/** The path of a one-file item's only file (an agent), as the write jobs take it. */
const SINGLE_FILE_PATH = 'file';

/** Where a new item goes: the place, and the repository and worker when it needs them. */
export interface ItemTarget {
    readonly place: ChatItemPlace;
    readonly repositoryId: string | null;
    readonly workerId: string | null;
}

/** Texts a repository write commits with. */
export interface RepoTexts {
    readonly title: string;
    readonly body: string;
}

export interface NewSkill {
    readonly folder: string;
    readonly description: string;
    readonly body: string;
}

export interface NewAgent {
    readonly name: string;
    readonly description: string;
    readonly model: AgentModel;
    /** A Landed agent's skills. */
    readonly skillRefs: readonly SkillRef[];
    /** An agent file's skills, by folder. */
    readonly skillFolders: readonly string[];
    readonly instructions: string;
}

const resultOf = (fields: Partial<ChatAppliedResult>): ChatAppliedResult =>
    ChatAppliedResult.parse(fields);

/** Writes an item's files where `target` says, through the worker; what it made. */
async function writeFiles(
    api: ApiClient,
    workspaceId: string,
    target: ItemTarget,
    item: { readonly kind: 'skill' | 'agent'; readonly name: string },
    files: ItemFile[],
    path: string,
    texts: RepoTexts,
    onStatus?: (line: string) => void,
): Promise<ChatAppliedResult> {
    if (target.workerId === null) throw new Error('No worker is picked.');
    if (target.place === ItemPlace.Repository) {
        if (target.repositoryId === null) throw new Error('No repository is picked.');
        const written = await writeRepoItem(
            api,
            workspaceId,
            { repositoryId: target.repositoryId, workerId: target.workerId },
            {
                item,
                files,
                title: texts.title,
                body: texts.body,
                openPr: true,
                draft: false,
                remote: REPO_REMOTE,
                tokenSecret: REPO_TOKEN_SECRET,
            },
            onStatus,
        );
        return resultOf({
            place: target.place,
            name: item.name,
            repositoryId: target.repositoryId,
            workerId: target.workerId,
            path,
            prUrl: written.pr?.url ?? null,
        });
    }
    const written = await writeGlobalItem(
        api,
        workspaceId,
        target.workerId,
        { item, files },
        onStatus,
    );
    return resultOf({
        place: target.place,
        name: item.name,
        workerId: target.workerId,
        path: item.kind === 'skill' ? path : written.path,
    });
}

/** Makes a suggested skill where `target` says. */
export async function createSkill(
    api: ApiClient,
    workspaceId: string,
    target: ItemTarget,
    skill: NewSkill,
    texts: RepoTexts,
    onStatus?: (line: string) => void,
): Promise<ChatAppliedResult> {
    const input = CreateSkillInput.parse({
        name: skill.folder,
        folderName: skill.folder,
        description: skill.description,
        invocation: SkillInvocation.enum.auto,
        body: skill.body,
        files: [],
    });
    if (target.place === ItemPlace.Landed) {
        const made = await api.post(skillsPath(workspaceId), input, Skill);
        return resultOf({ place: target.place, itemId: made.id, name: made.folderName });
    }
    const files = skillFolderFiles(input).map(({ path, content, executable, blob }) => ({
        path,
        content,
        executable,
        blob,
    }));
    return writeFiles(
        api,
        workspaceId,
        target,
        { kind: 'skill', name: skill.folder },
        files,
        skillPathOf(target.place, skill.folder) ?? '',
        texts,
        onStatus,
    );
}

/** Makes a suggested agent where `target` says. */
export async function createAgent(
    api: ApiClient,
    workspaceId: string,
    target: ItemTarget,
    agent: NewAgent,
    texts: RepoTexts,
    onStatus?: (line: string) => void,
): Promise<ChatAppliedResult> {
    if (target.place === ItemPlace.Landed) {
        const input = CreateAgentInput.parse({
            ...agentDefaults(),
            name: agent.name,
            description: agent.description,
            model: agent.model,
            instructions: agent.instructions,
            skills: agent.skillRefs,
            template: null,
        });
        const made = await api.post(agentsPath(workspaceId), input, Agent);
        return resultOf({ place: target.place, itemId: made.id, name: made.name });
    }
    const fileName = agentFileNameOf(agent.name);
    const content = agentFileText({ ...agent, skills: agent.skillFolders });
    return writeFiles(
        api,
        workspaceId,
        target,
        { kind: 'agent', name: fileName },
        [{ path: SINGLE_FILE_PATH, content, executable: false, blob: null }],
        agentPathOf(target.place, agent.name) ?? '',
        texts,
        onStatus,
    );
}
