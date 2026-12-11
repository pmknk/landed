import {
    DEFAULT_GITHUB_TOKEN_SECRET,
    TestRunKind,
    type SkillIndexRefresh,
} from '@landed/contracts';
import type { People } from '../../domain/ports/people';
import type { Repositories } from '../../domain/ports/repositories';
import type { SkillIndexSink } from '../../domain/ports/skill-index-sink';
import type { RunWorker, Workers } from '../../domain/ports/workers';
import { TestRunNotFound } from '../../domain/run.errors';
import { memberOf } from '../access/run-access';
import type { CreateTestRun } from './create-test-run.use-case';

/**
 * Reads the skill index again: a `scanRepo` per repository, on the oldest online worker with a
 * folder of it, and a `scanGlobal` per online worker that opted in to show its machine's own
 * skills. Narrowed to one repository (`repositoryId`) or to one worker (`workerId`: the
 * repositories it has a folder of, and its machine). Any member may ask (the Skills page's
 * Refresh); Landed asks itself, with no member, when a worker says hello. What no online
 * worker can read is answered as unreachable. A repository with changes still waiting in
 * Landed's branches also gets a `prStatus` read of their pull requests (on the worker that
 * wrote them when it is online), so a merge is noticed and the main branch read again.
 */
export class RefreshSkillIndex {
    constructor(
        private readonly deps: {
            people: People;
            workers: Workers;
            repositories: Repositories;
            createTestRun: CreateTestRun;
            skillIndex?: SkillIndexSink;
        },
    ) {}

    async execute(input: {
        /** The member who asked; null for Landed itself. */
        userId: string | null;
        workspaceId: string;
        repositoryId?: string;
        workerId?: string;
    }): Promise<SkillIndexRefresh> {
        if (input.userId !== null) {
            await memberOf(
                this.deps.people,
                { userId: input.userId, workspaceId: input.workspaceId },
                () => new TestRunNotFound(),
            );
        }
        const workers = await this.deps.workers.list(input.workspaceId);
        const usable = workers.filter(
            (worker) =>
                worker.online && (input.workerId === undefined || worker.id === input.workerId),
        );
        const createdBy = (worker: RunWorker) => input.userId ?? worker.createdBy ?? worker.id;
        const result: SkillIndexRefresh = {
            testRunIds: [],
            unreachableRepositoryIds: [],
            unreachableWorkerIds: [],
        };

        const repositories = (await this.deps.repositories.list(input.workspaceId)).filter(
            (repository) =>
                (input.repositoryId === undefined || repository.id === input.repositoryId) &&
                (input.workerId === undefined ||
                    repository.locations.some(({ workerId }) => workerId === input.workerId)),
        );
        for (const repository of repositories) {
            const worker = usable.find(({ id }) =>
                repository.locations.some(({ workerId }) => workerId === id),
            );
            if (worker === undefined) {
                result.unreachableRepositoryIds.push(repository.id);
                continue;
            }
            const run = await this.deps.createTestRun.queue({
                workspaceId: input.workspaceId,
                createdBy: createdBy(worker),
                request: {
                    kind: TestRunKind.enum.scanRepo,
                    workerId: worker.id,
                    projectId: null,
                    repositoryId: repository.id,
                },
            });
            result.testRunIds.push(run.id);
            const pending =
                (await this.deps.skillIndex?.pendingChanges(input.workspaceId, repository.id)) ??
                [];
            if (pending.length > 0) {
                const writer = usable.find(
                    ({ id }) =>
                        pending.some((change) => change.workerId === id) &&
                        repository.locations.some(({ workerId }) => workerId === id),
                );
                const status = await this.deps.createTestRun.queue({
                    workspaceId: input.workspaceId,
                    createdBy: createdBy(writer ?? worker),
                    request: {
                        kind: TestRunKind.enum.prStatus,
                        workerId: (writer ?? worker).id,
                        projectId: null,
                        repositoryId: repository.id,
                        prStatus: {
                            branches: pending.map(({ branch }) => branch).slice(0, 100),
                            remote: 'origin',
                            tokenSecret: DEFAULT_GITHUB_TOKEN_SECRET,
                        },
                    },
                });
                result.testRunIds.push(status.id);
            }
        }

        if (input.repositoryId === undefined) {
            const optedIn = workers.filter(
                (worker) =>
                    worker.showGlobalSkills &&
                    (input.workerId === undefined || worker.id === input.workerId),
            );
            for (const worker of optedIn) {
                if (!worker.online) {
                    result.unreachableWorkerIds.push(worker.id);
                    continue;
                }
                const run = await this.deps.createTestRun.queue({
                    workspaceId: input.workspaceId,
                    createdBy: createdBy(worker),
                    request: {
                        kind: TestRunKind.enum.scanGlobal,
                        workerId: worker.id,
                        projectId: null,
                    },
                });
                result.testRunIds.push(run.id);
            }
        }
        return result;
    }
}
