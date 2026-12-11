import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
    LIVE_ITEM_DATA,
    LiveItem,
    type GlobalWriteResult,
    type ItemKey,
    type ReadItemTarget,
    type RepoWriteResult,
} from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { isOnline, workerQueries } from '@landed/web-workers';
import { AGENT_QUERY_ROOT } from '../../../entities/agent';
import {
    LIBRARY_INDEX_ROOT,
    skillIndexQueries,
    useFileItemCatalog,
    type FileItemKind,
    type FileItemRow,
} from '../../../entities/skill';
import {
    runItemJob,
    useRepoWorkerPicker,
    writeGlobalItem,
    writeRepoItem,
} from '../../../entities/test-run';
import type { ItemPlace } from '../model/item-place';
import { TransferFailed, type WriteTexts } from './skill-io';

/** A Landed agent or instruction as one file's text, to copy, compare and merge. */
export interface LandedFileCopy {
    readonly id: string;
    /** Its file name: `code-reviewer` (an agent), `testing` (an instruction). */
    readonly name: string;
    /** What a person calls it: `Code reviewer`. */
    readonly label: string;
    readonly text: string;
}

/** How one kind lives in Landed: its items as files, and how a file is saved there. */
export interface LandedFiles {
    readonly copies: readonly LandedFileCopy[] | undefined;
    /** What of a file a Landed save leaves out, said before it is saved. */
    readonly unmappedOf: (name: string, text: string) => readonly string[];
    /** Saves a file as a Landed item, new or over `existing`; answers its id. */
    readonly save: (
        name: string,
        text: string,
        existing: LandedFileCopy | undefined,
    ) => Promise<string>;
    readonly remove: (copy: LandedFileCopy) => Promise<void>;
}

/** One copy of an agent or instruction file, wherever it lives. */
export type FileCopy =
    | {
          readonly location: 'landed';
          readonly key: string;
          readonly item: ItemKey;
          readonly place: ItemPlace;
          readonly landed: LandedFileCopy;
      }
    | {
          readonly location: 'repo' | 'global';
          readonly key: string;
          readonly item: ItemKey;
          readonly place: ItemPlace;
          readonly row: FileItemRow;
      };

/** What a file write did, by where it went. */
export type FileWriteOutcome =
    | { readonly location: 'landed'; readonly id: string }
    | { readonly location: 'repo'; readonly result: RepoWriteResult }
    | { readonly location: 'global'; readonly result: GlobalWriteResult };

/** Reads one agent or instruction file live on a worker. */
export function readItemOnce(
    api: ReturnType<typeof useApiClient>,
    workspaceId: string,
    target: ReadItemTarget,
    workerId: string,
): Promise<LiveItem> {
    return runItemJob(
        api,
        workspaceId,
        { kind: 'readItem', workerId, projectId: null, target },
        LIVE_ITEM_DATA,
        LiveItem,
        { timeoutMs: 120_000 },
    );
}

/**
 * Reads and writes agent or instruction files wherever they live, as Copy, Move and Merge
 * need: Landed through its kind's `LandedFiles`, a repository through a pull request from
 * `landed/<kind>-<name>`, a machine's `~/.claude` through an atomic write.
 */
export function useFileIo(workspaceId: string, kind: FileItemKind, landed: LandedFiles) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    const catalog = useFileItemCatalog(workspaceId, kind);
    const pickWorker = useRepoWorkerPicker(workspaceId);
    const workers = useQuery({ ...workerQueries.list(api, workspaceId), refetchInterval: 10_000 });
    const repositories = useQuery(skillIndexQueries.repositories(api, workspaceId));
    const online = (workerId: string): boolean =>
        (workers.data?.workers ?? []).some((one) => one.id === workerId && isOnline(one));

    const copies: FileCopy[] | undefined =
        catalog.rows === undefined || landed.copies === undefined
            ? undefined
            : [
                  ...landed.copies.map(
                      (copy): FileCopy => ({
                          location: 'landed',
                          key: `landed:${copy.id}`,
                          item: { kind, name: copy.name } as ItemKey,
                          place: { location: 'landed' },
                          landed: copy,
                      }),
                  ),
                  ...catalog.rows.map(
                      (row): FileCopy => ({
                          location: row.location,
                          key: row.key,
                          item: row.item,
                          place:
                              row.location === 'repo'
                                  ? {
                                        location: 'repo',
                                        repositoryId: row.placeId,
                                        repositoryKey: row.placeName,
                                    }
                                  : {
                                        location: 'global',
                                        workerId: row.placeId,
                                        workerName: row.placeName,
                                    },
                          row,
                      }),
                  ),
              ];

    /** A copy's text, live for a Repo (its branch while a change waits) or Global file. */
    async function read(copy: FileCopy): Promise<string> {
        if (copy.location === 'landed') return copy.landed.text;
        const { row } = copy;
        let target: ReadItemTarget;
        let workerId: string | null;
        if (row.location === 'repo') {
            target = {
                location: 'repo',
                repositoryId: row.placeId,
                item: row.item,
                ...(row.change?.op === 'put' ? { branch: row.change.branch } : {}),
            };
            workerId = pickWorker(row.placeId, row.change?.workerId);
        } else {
            target = { location: 'global', workerId: row.placeId, item: row.item };
            workerId = online(row.placeId) ? row.placeId : null;
        }
        if (workerId === null) throw new TransferFailed('offline');
        const live = await readItemOnce(api, workspaceId, target, workerId);
        if (live.text === null) throw new TransferFailed('failed', `${live.path} is not there.`);
        return live.text;
    }

    const at = (copy: FileCopy, place: ItemPlace): boolean =>
        place.location === 'landed'
            ? copy.location === 'landed'
            : place.location === 'repo'
              ? copy.location === 'repo' && copy.row.placeId === place.repositoryId
              : copy.location === 'global' && copy.row.placeId === place.workerId;

    /** The copy already at a place under a name, if there is one. */
    const existingAt = (place: ItemPlace, name: string): FileCopy | undefined =>
        (copies ?? []).find((copy) => copy.item.name === name && at(copy, place));

    /** Names taken at a place. */
    const takenAt = (place: ItemPlace): Set<string> =>
        new Set((copies ?? []).filter((copy) => at(copy, place)).map((copy) => copy.item.name));

    /** Writes a file at a place: a Landed save, a pull request, or a `~/.claude` write. */
    async function write(
        place: ItemPlace,
        item: ItemKey,
        text: string,
        texts: WriteTexts,
        onStatus?: (line: string) => void,
    ): Promise<FileWriteOutcome> {
        const existing = existingAt(place, item.name);
        if (place.location === 'landed') {
            const id = await landed.save(
                item.name,
                text,
                existing?.location === 'landed' ? existing.landed : undefined,
            );
            return { location: 'landed', id };
        }
        const files = [{ path: 'file', content: text, executable: false, blob: null }];
        if (place.location === 'repo') {
            const preferred =
                existing?.location === 'repo' ? (existing.row.change?.workerId ?? null) : null;
            const workerId = pickWorker(place.repositoryId, preferred);
            if (workerId === null) throw new TransferFailed('offline');
            const result = await writeRepoItem(
                api,
                workspaceId,
                { repositoryId: place.repositoryId, workerId },
                {
                    item,
                    files,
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
        if (!online(place.workerId)) throw new TransferFailed('offline');
        const result = await writeGlobalItem(
            api,
            workspaceId,
            place.workerId,
            { item, files },
            onStatus,
        );
        return { location: 'global', result };
    }

    /** Removes a copy where it is: Landed deletes it, a repository by a pull request. */
    async function remove(
        copy: FileCopy,
        texts: WriteTexts,
        onStatus?: (line: string) => void,
    ): Promise<void> {
        if (copy.location === 'landed') {
            await landed.remove(copy.landed);
            return;
        }
        const { row } = copy;
        if (row.location === 'repo') {
            const workerId = pickWorker(row.placeId, row.change?.workerId);
            if (workerId === null) throw new TransferFailed('offline');
            await writeRepoItem(
                api,
                workspaceId,
                { repositoryId: row.placeId, workerId },
                {
                    item: row.item,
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
        if (!online(row.placeId)) throw new TransferFailed('offline');
        await writeGlobalItem(
            api,
            workspaceId,
            row.placeId,
            { item: row.item, files: null },
            onStatus,
        );
    }

    async function invalidate(): Promise<void> {
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: AGENT_QUERY_ROOT }),
            queryClient.invalidateQueries({ queryKey: LIBRARY_INDEX_ROOT }),
            queryClient.invalidateQueries({ queryKey: ['instructions'] }),
        ]);
    }

    return {
        kind,
        landed,
        copies,
        ready:
            copies !== undefined && workers.data !== undefined && repositories.data !== undefined,
        workers: workers.data?.workers ?? [],
        repositories: repositories.data?.repositories ?? [],
        read,
        existingAt,
        takenAt,
        write,
        remove,
        invalidate,
    };
}

export type FileIo = ReturnType<typeof useFileIo>;
