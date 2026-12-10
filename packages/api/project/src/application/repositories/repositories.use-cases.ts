import type { Clock, IdGenerator } from '@landed/kernel';
import {
    RepositoryId,
    type CreateRepositoryInput,
    type Repository as RepositoryView,
    type RepositoryList,
    type RepositorySettings,
    type RepositoryUse,
    type UpdateRepositoryInput,
    RepositorySettings as RepositorySettingsSchema,
} from '@landed/contracts';
import {
    ConcurrencyError,
    RepositoryInUse,
    RepositoryNotFound,
    UnknownWorker,
} from '../../domain/project.errors';
import type { ProjectRepository } from '../../domain/ports/project.repository';
import type { RepositoryStore } from '../../domain/ports/repository.store';
import type { RepositoryUses } from '../../domain/ports/repository-uses';
import type { Workers } from '../../domain/ports/workers';
import type { Workspaces } from '../../domain/ports/workspaces';
import { Repository } from '../../domain/repository/repository.aggregate';
import { assertRepositoryEditor, assertRepositoryReader } from '../access/repository-access';
import { usesByKey } from './repository-uses';

interface Deps {
    readonly repositories: RepositoryStore;
    readonly projects: ProjectRepository;
    readonly repositoryUses: RepositoryUses;
    readonly workers: Workers;
    readonly workspaces: Workspaces;
}

type Member = { userId: string; workspaceId: string };

/** The repository as the web app reads it, with what uses it. */
export function repositoryViewOf(
    repository: Repository,
    usedBy: readonly RepositoryUse[],
): RepositoryView {
    return {
        ...repository.settings,
        id: repository.id,
        version: repository.version,
        createdAt: repository.createdAt.toISOString(),
        updatedAt: repository.updatedAt.toISOString(),
        usedBy: [...usedBy],
    };
}

/** The workspace's repository with this id; throws `RepositoryNotFound` when it has none. */
async function repositoryOf(
    repositories: RepositoryStore,
    input: { workspaceId: string; repositoryId: string },
): Promise<Repository> {
    // Postgres would fail on a malformed id with its own error (22P02).
    if (!RepositoryId.safeParse(input.repositoryId).success) throw new RepositoryNotFound();
    const repository = await repositories.get(input.workspaceId, input.repositoryId);
    if (repository === null) throw new RepositoryNotFound();
    return repository;
}

/** Throws `UnknownWorker` when a location names a worker the workspace does not have. */
async function assertWorkers(
    workers: Workers,
    input: Member,
    settings: RepositorySettings,
): Promise<void> {
    if (settings.locations.length === 0) return;
    const ids = await workers.idsOf(input.userId, input.workspaceId);
    if (settings.locations.some(({ workerId }) => !ids.has(workerId))) throw new UnknownWorker();
}

/** A workspace's repositories, by key, with what uses each, for any of its members. */
export class ListRepositories {
    constructor(private readonly deps: Deps) {}

    async execute(input: Member): Promise<RepositoryList> {
        await assertRepositoryReader(this.deps.workspaces, input);
        const repositories = await this.deps.repositories.listByWorkspace(input.workspaceId);
        const uses = await usesByKey(this.deps, input, repositories);
        return {
            repositories: repositories.map((repository) =>
                repositoryViewOf(repository, uses.get(repository.key) ?? []),
            ),
        };
    }
}

/** One repository of the workspace, with what uses it, for any of its members. */
export class GetRepository {
    constructor(private readonly deps: Deps) {}

    async execute(input: Member & { repositoryId: string }): Promise<RepositoryView> {
        await assertRepositoryReader(this.deps.workspaces, input);
        const repository = await repositoryOf(this.deps.repositories, input);
        const uses = await usesByKey(this.deps, input, [repository]);
        return repositoryViewOf(repository, uses.get(repository.key) ?? []);
    }
}

/**
 * An Owner or an Admin adds a repository to the workspace. A key another repository has is
 * refused with `RepositoryKeyTaken`, a location on a worker the workspace does not have with
 * `UnknownWorker`. The folders themselves are checked on the workers when jobs run.
 */
export class CreateRepository {
    constructor(private readonly deps: Deps & { ids: IdGenerator; clock: Clock }) {}

    async execute(input: Member & { repository: CreateRepositoryInput }): Promise<RepositoryView> {
        await assertRepositoryEditor(this.deps.workspaces, input);
        const settings = RepositorySettingsSchema.parse(input.repository);
        await assertWorkers(this.deps.workers, input, settings);
        const repository = Repository.create({
            id: this.deps.ids.next(),
            workspaceId: input.workspaceId,
            settings,
            clock: this.deps.clock,
        });
        await this.deps.repositories.add(repository);
        return repositoryViewOf(repository, []);
    }
}

/**
 * An Owner or an Admin saves a repository as its next version; a save on a stale version is
 * refused with `ConcurrencyError`. Renaming the key of a repository that projects or blocks use
 * is refused with `RepositoryInUse`, with the uses.
 */
export class UpdateRepository {
    constructor(private readonly deps: Deps & { clock: Clock }) {}

    async execute(
        input: Member & { repositoryId: string; repository: UpdateRepositoryInput },
    ): Promise<RepositoryView> {
        await assertRepositoryEditor(this.deps.workspaces, input);
        const repository = await repositoryOf(this.deps.repositories, input);
        const { version, ...rest } = input.repository;
        const settings = RepositorySettingsSchema.parse(rest);
        if (repository.version !== version) throw new ConcurrencyError();
        await assertWorkers(this.deps.workers, input, settings);
        const uses = (await usesByKey(this.deps, input, [repository])).get(repository.key) ?? [];
        // Blocks name it by key, and the tickets of projects that use it carry it by key, so a
        // key that anything uses stays.
        if (settings.key !== repository.key && uses.length > 0) throw new RepositoryInUse(uses);
        repository.update(settings, this.deps.clock);
        await this.deps.repositories.save(repository, version);
        return repositoryViewOf(repository, uses);
    }
}

/**
 * An Owner or an Admin removes a repository from the workspace; one that projects or blocks
 * use is refused with `RepositoryInUse`, with the uses. Its folders on the workers are left
 * as they are.
 */
export class DeleteRepository {
    constructor(private readonly deps: Deps) {}

    async execute(input: Member & { repositoryId: string }): Promise<void> {
        await assertRepositoryEditor(this.deps.workspaces, input);
        const repository = await repositoryOf(this.deps.repositories, input);
        const uses = (await usesByKey(this.deps, input, [repository])).get(repository.key) ?? [];
        if (uses.length > 0) throw new RepositoryInUse(uses);
        await this.deps.repositories.delete(repository);
    }
}

/**
 * The workspace's repositories, for Landed's own work (a worker claiming a job, the run
 * context reading a ticket's repositories): no member check, as no person asks.
 */
export class ListWorkspaceRepositories {
    constructor(private readonly deps: { repositories: RepositoryStore }) {}

    async execute(input: { workspaceId: string }): Promise<RepositoryView[]> {
        const repositories = await this.deps.repositories.listByWorkspace(input.workspaceId);
        return repositories.map((repository) => repositoryViewOf(repository, []));
    }
}
