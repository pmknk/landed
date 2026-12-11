import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
    Agent,
    CreateSkillInput,
    parseSkillMarkdown,
    Skill,
    SKILL_FILE_NAME,
    SkillInvocation,
    UpdateSkillInput,
    type GlobalWriteResult,
    type ItemFile,
    type ReadSkillTarget,
    type RepoWriteResult,
    type SkillRef,
} from '@landed/contracts';
import { useApiClient, type ApiClient } from '@landed/web-shell';
import { isOnline, workerQueries } from '@landed/web-workers';
import { AGENT_QUERY_ROOT, agentPath } from '../../../entities/agent';
import {
    LIBRARY_INDEX_ROOT,
    SKILL_QUERY_ROOT,
    skillIndexQueries,
    skillPath,
    skillsPath,
    useSkillCatalog,
    type CatalogSkill,
    type LandedCatalogSkill,
} from '../../../entities/skill';
import {
    readSkillOnce,
    useRepoWorkerPicker,
    writeGlobalItem,
    writeRepoItem,
} from '../../../entities/test-run';
import { itemFilesOfLive, itemFilesOfSkill } from '../../../shared/lib/item-files';
import { slugOf } from '../../../shared/lib/slug';
import type { ItemPlace } from '../model/item-place';

/** Why reading or writing a copy could not start or failed. */
export class TransferFailed extends Error {
    constructor(
        readonly reason: 'offline' | 'invalid' | 'failed',
        message?: string,
    ) {
        super(message ?? reason);
        this.name = 'TransferFailed';
    }
}

/** What a write did, by where it went. */
export type WriteOutcome =
    | { readonly location: 'landed'; readonly skill: Skill }
    | { readonly location: 'repo'; readonly result: RepoWriteResult }
    | { readonly location: 'global'; readonly result: GlobalWriteResult };

/** Texts the writes put in commits and pull requests. */
export interface WriteTexts {
    readonly title: string;
    readonly body: string;
}

/**
 * Reads and writes whole skill folders wherever they live — Landed, a repository (on its
 * `landed/*` branch, as a pull request) or a machine's `~/.claude` — for Copy, Move and Merge.
 * Repo and Global folders are read live on a worker that has them; binary files are put in
 * Landed's store on the way, so every write sends them by checksum.
 */
export function useSkillIo(workspaceId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    const catalog = useSkillCatalog(workspaceId);
    const pickWorker = useRepoWorkerPicker(workspaceId);
    const workers = useQuery({ ...workerQueries.list(api, workspaceId), refetchInterval: 10_000 });
    const repositories = useQuery(skillIndexQueries.repositories(api, workspaceId));
    const online = (workerId: string): boolean =>
        (workers.data?.workers ?? []).some((one) => one.id === workerId && isOnline(one));

    /** The worker that reads or writes at a place; null when none is online. */
    function workerAt(place: ItemPlace, preferred?: string | null): string | null {
        if (place.location === 'repo') return pickWorker(place.repositoryId, preferred);
        if (place.location === 'global') return online(place.workerId) ? place.workerId : null;
        return null;
    }

    /** A skill's whole folder; a Repo skill waiting in a pull request as its branch has it. */
    async function read(skill: CatalogSkill): Promise<ItemFile[]> {
        if (skill.location === 'landed') return itemFilesOfSkill(skill.skill);
        let target: ReadSkillTarget;
        let workerId: string | null;
        if (skill.location === 'repo') {
            const change = skill.change;
            target = {
                location: 'repo',
                repositoryId: skill.repositoryId,
                folder: skill.folder,
                ...(change?.op === 'put' ? { branch: change.branch } : {}),
            };
            workerId = pickWorker(skill.repositoryId, change?.workerId);
        } else {
            target = { location: 'global', workerId: skill.workerId, folder: skill.folder };
            workerId = online(skill.workerId) ? skill.workerId : null;
        }
        if (workerId === null) throw new TransferFailed('offline');
        const live = await readSkillOnce(api, workspaceId, target, workerId);
        return itemFilesOfLive(api, workspaceId, live);
    }

    /** The skill already at a place under a folder name, if there is one. */
    function existingAt(place: ItemPlace, folder: string): CatalogSkill | undefined {
        const all = catalog.all ?? [];
        return all.find((skill) => {
            if (skill.folder !== folder) return false;
            if (place.location === 'landed') return skill.location === 'landed';
            if (place.location === 'repo') {
                return skill.location === 'repo' && skill.repositoryId === place.repositoryId;
            }
            return skill.location === 'global' && skill.workerId === place.workerId;
        });
    }

    /** Folder names taken at a place. */
    function takenAt(place: ItemPlace): Set<string> {
        const all = catalog.all ?? [];
        return new Set(
            all
                .filter((skill) =>
                    place.location === 'landed'
                        ? skill.location === 'landed'
                        : place.location === 'repo'
                          ? skill.location === 'repo' && skill.repositoryId === place.repositoryId
                          : skill.location === 'global' && skill.workerId === place.workerId,
                )
                .map(({ folder }) => folder),
        );
    }

    /** A folder name as a place keeps it: Landed's are lower-case slugs. */
    const folderFor = (place: ItemPlace, folder: string): string =>
        place.location === 'landed' ? slugOf(folder) || 'skill' : folder;

    /** Writes a whole folder at a place: a Landed save, a pull request, or a Global write. */
    async function write(
        place: ItemPlace,
        folder: string,
        files: readonly ItemFile[],
        texts: WriteTexts,
        onStatus?: (line: string) => void,
    ): Promise<WriteOutcome> {
        const item = { kind: 'skill' as const, name: folder };
        if (place.location === 'landed') {
            const existing = existingAt(place, folder);
            return {
                location: 'landed',
                skill: await saveLanded(
                    api,
                    workspaceId,
                    folder,
                    files,
                    existing?.location === 'landed' ? existing : undefined,
                ),
            };
        }
        const workerId = workerAt(
            place,
            place.location === 'repo' ? existingRepoWorker(place, folder) : undefined,
        );
        if (workerId === null) throw new TransferFailed('offline');
        if (place.location === 'repo') {
            const result = await writeRepoItem(
                api,
                workspaceId,
                { repositoryId: place.repositoryId, workerId },
                {
                    item,
                    files: [...files],
                    title: texts.title,
                    body: texts.body,
                    openPr: true,
                    draft: false,
                    remote: 'origin',
                    tokenSecret: 'GITHUB_TOKEN',
                },
                onStatus,
            );
            return { location: 'repo', result };
        }
        const result = await writeGlobalItem(
            api,
            workspaceId,
            workerId,
            { item, files: [...files] },
            onStatus,
        );
        return { location: 'global', result };
    }

    function existingRepoWorker(
        place: Extract<ItemPlace, { location: 'repo' }>,
        folder: string,
    ): string | null {
        const existing = existingAt(place, folder);
        return existing?.location === 'repo' ? (existing.change?.workerId ?? null) : null;
    }

    /**
     * Removes a skill where it is: a Landed skill is deleted, a Repo skill removed by a pull
     * request, a Global skill's folder removed from `~/.claude`.
     */
    async function remove(
        skill: CatalogSkill,
        texts: WriteTexts,
        onStatus?: (line: string) => void,
    ): Promise<void> {
        const item = { kind: 'skill' as const, name: skill.folder };
        if (skill.location === 'landed') {
            await api.delete(skillPath(workspaceId, skill.skill.id));
            return;
        }
        if (skill.location === 'repo') {
            const workerId = pickWorker(skill.repositoryId, skill.change?.workerId);
            if (workerId === null) throw new TransferFailed('offline');
            await writeRepoItem(
                api,
                workspaceId,
                { repositoryId: skill.repositoryId, workerId },
                {
                    item,
                    files: null,
                    title: texts.title,
                    body: texts.body,
                    openPr: true,
                    draft: false,
                    remote: 'origin',
                    tokenSecret: 'GITHUB_TOKEN',
                },
                onStatus,
            );
            return;
        }
        if (!online(skill.workerId)) throw new TransferFailed('offline');
        await writeGlobalItem(api, workspaceId, skill.workerId, { item, files: null }, onStatus);
    }

    /** Points every agent that lists one skill at another instead. */
    async function repoint(agents: readonly Agent[], from: SkillRef, to: SkillRef): Promise<void> {
        const same = (a: SkillRef, b: SkillRef) =>
            a.kind === 'landed' && b.kind === 'landed'
                ? a.skillId === b.skillId
                : a.kind === 'repo' &&
                  b.kind === 'repo' &&
                  a.repositoryId === b.repositoryId &&
                  a.folder === b.folder;
        for (const agent of agents) {
            if (!agent.skills.some((ref) => same(ref, from))) continue;
            const skills = agent.skills.some((ref) => same(ref, to))
                ? agent.skills.filter((ref) => !same(ref, from))
                : agent.skills.map((ref) => (same(ref, from) ? to : ref));
            await api.put(agentPath(workspaceId, agent.id), { ...agent, skills }, Agent);
        }
    }

    /** Reads every list a transfer may have changed again. */
    async function invalidate(): Promise<void> {
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: SKILL_QUERY_ROOT }),
            queryClient.invalidateQueries({ queryKey: AGENT_QUERY_ROOT }),
            queryClient.invalidateQueries({ queryKey: LIBRARY_INDEX_ROOT }),
        ]);
    }

    return {
        catalog,
        /** Whether the workers and repositories are read, so `workerAt` can answer. */
        ready:
            catalog.all !== undefined &&
            workers.data !== undefined &&
            repositories.data !== undefined,
        workers: workers.data?.workers ?? [],
        workerAt,
        read,
        existingAt,
        takenAt,
        folderFor,
        write,
        remove,
        repoint,
        invalidate,
    };
}

export type SkillIo = ReturnType<typeof useSkillIo>;

/** A Landed skill made or saved from a folder's files: SKILL.md's frontmatter and body. */
async function saveLanded(
    api: ApiClient,
    workspaceId: string,
    folder: string,
    files: readonly ItemFile[],
    existing: LandedCatalogSkill | undefined,
): Promise<Skill> {
    const skillMd = files.find(({ path }) => path === SKILL_FILE_NAME);
    if (skillMd === undefined || skillMd.blob !== null) throw new TransferFailed('invalid');
    const markdown = parseSkillMarkdown(skillMd.content);
    const settings = {
        name: (markdown.name ?? existing?.name ?? folder).slice(0, 64),
        folderName: existing?.folder ?? folder,
        description: (markdown.description ?? '').slice(0, 1024),
        invocation: markdown.explicitOnly
            ? SkillInvocation.enum.explicit
            : SkillInvocation.enum.auto,
        body: markdown.body,
        files: files
            .filter(({ path }) => path !== SKILL_FILE_NAME)
            .map(({ path, content, executable, blob }) => ({
                path,
                content: blob === null ? content : '',
                executable,
                blob,
            })),
    };
    if (existing !== undefined) {
        const input = UpdateSkillInput.safeParse({ ...settings, version: existing.skill.version });
        if (!input.success) throw new TransferFailed('invalid');
        return api.put(skillPath(workspaceId, existing.skill.id), input.data, Skill);
    }
    const input = CreateSkillInput.safeParse(settings);
    if (!input.success) throw new TransferFailed('invalid');
    return api.post(skillsPath(workspaceId), input.data, Skill);
}
