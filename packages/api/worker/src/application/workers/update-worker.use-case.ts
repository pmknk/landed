import type { Clock, EventBus } from '@landed/kernel';
import type { UpdateWorkerInput, WorkerSummary } from '@landed/contracts';
import { NotAllowedToEditWorker } from '../../domain/worker.errors';
import { WorkerSettingsChanged } from '../../domain/worker/worker-events';
import type { WorkerRepository } from '../../domain/ports/worker.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { workerOfMember } from './member-access';
import { summaryOf } from './worker-summary';

/**
 * An Owner, an Admin or the person who added the worker changes its settings: whether Landed
 * shows its machine's personal Claude Code skills. Anyone else is refused with
 * `NotAllowedToEditWorker`; a person outside the workspace with `WorkerNotFound`. Publishes
 * `WorkerSettingsChanged` after the save.
 */
export class UpdateWorker {
    constructor(
        private readonly deps: {
            workers: WorkerRepository;
            workspaces: Workspaces;
            clock: Clock;
            events?: EventBus;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        workerId: string;
        settings: UpdateWorkerInput;
    }): Promise<WorkerSummary> {
        const worker = await workerOfMember(this.deps, input);
        const allowed =
            worker.createdBy === input.userId ||
            (await this.deps.workspaces.isOwnerOrAdmin(input.userId, input.workspaceId));
        if (!allowed) throw new NotAllowedToEditWorker();
        worker.setShowGlobalSkills(input.settings.showGlobalSkills);
        await this.deps.workers.saveSettings(worker);
        await this.deps.events?.publishAll([
            new WorkerSettingsChanged(
                worker.workspaceId,
                worker.id,
                worker.showGlobalSkills,
                this.deps.clock.now(),
            ),
        ]);
        return summaryOf(worker, this.deps.clock.now());
    }
}
