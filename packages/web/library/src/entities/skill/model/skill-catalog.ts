import { useQuery } from '@tanstack/react-query';
import type {
    ItemChange,
    GlobalSkill,
    RepoSkill,
    Skill,
    SkillIndexFile,
    SkillInvocation,
    SkillRef,
} from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { workerQueries } from '@landed/web-workers';
import { skillIndexQueries } from '../api/skill-index.queries';
import { skillQueries } from '../api/skill.queries';
import { libraryIndexQueries, pendingChangeOf } from '../api/library-index.queries';

interface CatalogBase {
    /** Unique in the catalog, stable across reloads. */
    readonly key: string;
    readonly name: string;
    readonly description: string;
    readonly invocation: SkillInvocation;
    /** The folder Claude Code knows it by. */
    readonly folder: string;
    /** Every file, SKILL.md included: path, size, kind. */
    readonly files: readonly SkillIndexFile[];
}

/** A Landed skill: kept in Landed, in every run of an agent that lists it. */
export interface LandedCatalogSkill extends CatalogBase {
    readonly location: 'landed';
    readonly ref: SkillRef;
    readonly skill: Skill;
}

/** A Repo skill: a repository's `.claude/skills/<folder>/`, as its main branch has it. */
export interface RepoCatalogSkill extends CatalogBase {
    readonly location: 'repo';
    readonly ref: SkillRef;
    readonly repositoryId: string;
    /** The repository's key (`hortus`); its id while the repositories load. */
    readonly repositoryKey: string;
    readonly row: RepoSkill;
    /** Landed's change of it waiting in a pull request (its branch's version is shown). */
    readonly change: ItemChange | undefined;
    /** Only on its branch: a new skill whose pull request is not merged yet. */
    readonly pendingOnly: boolean;
}

/** A Global skill: `~/.claude/skills/<folder>/` on a worker that opted in. Never assigned. */
export interface GlobalCatalogSkill extends CatalogBase {
    readonly location: 'global';
    readonly workerId: string;
    /** The worker's name (`MacBook Pro`). */
    readonly workerName: string;
    readonly row: GlobalSkill;
}

export type CatalogSkill = LandedCatalogSkill | RepoCatalogSkill | GlobalCatalogSkill;

/** What makes skills duplicates: the same folder name (any case) in two or more places. */
export const duplicateKey = ({ folder }: { readonly folder: string }): string =>
    folder.toLowerCase();

/** The skills whose folder name is also used somewhere else, by `duplicateKey`. */
export function duplicateGroups(all: readonly CatalogSkill[]): Map<string, CatalogSkill[]> {
    const groups = new Map<string, CatalogSkill[]>();
    for (const skill of all) {
        const key = duplicateKey(skill);
        groups.set(key, [...(groups.get(key) ?? []), skill]);
    }
    for (const [key, group] of groups) if (group.length < 2) groups.delete(key);
    return groups;
}

/** A reference as one string, to compare and key by. */
export const skillRefKey = (ref: SkillRef): string =>
    ref.kind === 'landed' ? `landed:${ref.skillId}` : `repo:${ref.repositoryId}:${ref.folder}`;

const textSize = (text: string): number => new TextEncoder().encode(text).length;

/** A Landed skill as the catalog lists it. */
export function landedCatalogSkill(skill: Skill): LandedCatalogSkill {
    const ref: SkillRef = { kind: 'landed', skillId: skill.id };
    return {
        location: 'landed',
        key: skillRefKey(ref),
        ref,
        skill,
        name: skill.name,
        description: skill.description,
        invocation: skill.invocation,
        folder: skill.folderName,
        files: [
            { path: 'SKILL.md', size: textSize(skill.body), binary: false, executable: false },
            ...skill.files.map((file) => ({
                path: file.path,
                size: file.blob ? file.blob.size : textSize(file.content),
                binary: file.blob !== null,
                executable: file.executable,
            })),
        ],
    };
}

/**
 * Every skill the workspace can see, in one list: Landed skills, then Repo skills, then Global
 * ones, each by name. Undefined while the Landed skills load; the index joins when it is read.
 */
export function useSkillCatalog(workspaceId: string) {
    const api = useApiClient();
    const skills = useQuery(skillQueries.list(api, workspaceId));
    const index = useQuery(skillIndexQueries.index(api, workspaceId));
    const repositories = useQuery(skillIndexQueries.repositories(api, workspaceId));
    const workers = useQuery(workerQueries.list(api, workspaceId));
    const libraryIndex = useQuery(libraryIndexQueries.index(api, workspaceId));
    const changes = libraryIndex.data?.changes;
    const repoKeys = new Map(
        (repositories.data?.repositories ?? []).map((repository) => [
            repository.id,
            repository.key,
        ]),
    );
    const workerNames = new Map(
        (workers.data?.workers ?? []).map((worker) => [worker.id, worker.name]),
    );
    const byName = (a: CatalogSkill, b: CatalogSkill) => a.name.localeCompare(b.name);
    const landed = (skills.data?.skills ?? []).map(landedCatalogSkill).sort(byName);
    const indexedRows = index.data?.repo ?? [];
    // New skills waiting in their pull requests are listed too, from their branches.
    const pendingRows: RepoSkill[] = (changes ?? []).flatMap((change) =>
        change.item.kind === 'skill' &&
        change.op === 'put' &&
        (change.state === 'open' || change.state === 'pushed') &&
        !indexedRows.some(
            (row) => row.repositoryId === change.repositoryId && row.folder === change.item.name,
        )
            ? [
                  {
                      repositoryId: change.repositoryId,
                      folder: change.item.name,
                      name: change.item.name,
                      description: '',
                      invocation: 'auto' as const,
                      files: [],
                      skipped: [],
                      environment: null,
                      commit: change.commit,
                      scannedAt: change.updatedAt,
                  },
              ]
            : [],
    );
    const repo: RepoCatalogSkill[] = [...indexedRows, ...pendingRows]
        .map((row) => {
            const ref: SkillRef = {
                kind: 'repo',
                repositoryId: row.repositoryId,
                folder: row.folder,
            };
            return {
                location: 'repo' as const,
                key: skillRefKey(ref),
                ref,
                row,
                repositoryId: row.repositoryId,
                repositoryKey: repoKeys.get(row.repositoryId) ?? row.repositoryId.slice(0, 8),
                name: row.name,
                description: row.description,
                invocation: row.invocation,
                folder: row.folder,
                files: row.files,
                change: pendingChangeOf(changes, row.repositoryId, {
                    kind: 'skill',
                    name: row.folder,
                }),
                pendingOnly: pendingRows.includes(row),
            };
        })
        .sort(byName);
    const global: GlobalCatalogSkill[] = (index.data?.global ?? [])
        .map((row) => ({
            location: 'global' as const,
            key: `global:${row.workerId}:${row.folder}`,
            row,
            workerId: row.workerId,
            workerName: workerNames.get(row.workerId) ?? row.workerId.slice(0, 8),
            name: row.name,
            description: row.description,
            invocation: row.invocation,
            folder: row.folder,
            files: row.files,
        }))
        .sort(byName);
    const all: CatalogSkill[] | undefined = skills.data
        ? [...landed, ...repo, ...global]
        : undefined;
    return {
        all,
        landed,
        repo,
        global,
        skillsQuery: skills,
        indexQuery: index,
        libraryIndexQuery: libraryIndex,
        changes: changes ?? [],
        /** A referenced skill; undefined when it is gone (or the index is not read yet). */
        byRef: (ref: SkillRef): LandedCatalogSkill | RepoCatalogSkill | undefined => {
            const key = skillRefKey(ref);
            return [...landed, ...repo].find((skill) => skill.key === key);
        },
        repoKeyOf: (repositoryId: string): string | undefined => repoKeys.get(repositoryId),
    };
}
