import type { Clock, EventBus } from '@landed/kernel';
import { WorkspaceId, type RenamedWorkspace } from '@landed/contracts';
import { WorkspaceNotFound } from '../../domain/workspace.errors';
import type { WorkspaceRepository } from '../../domain/ports/workspace.repository';

/**
 * An Owner or an Admin gives their workspace a new name. Anyone who is not a member is refused
 * with `WorkspaceNotFound`, as for a workspace that does not exist; a Member with
 * `NotAllowedToRenameWorkspace`. The save checks the version the workspace was loaded at, so
 * a rename that lost a race is refused with `ConcurrencyError`. The rename is published after
 * the save.
 */
export class RenameWorkspace {
    constructor(
        private readonly deps: {
            workspaces: WorkspaceRepository;
            clock: Clock;
            events: EventBus;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        name: string;
    }): Promise<RenamedWorkspace> {
        // Postgres would fail on a malformed id with its own error (22P02).
        if (!WorkspaceId.safeParse(input.workspaceId).success) throw new WorkspaceNotFound();
        const workspace = await this.deps.workspaces.get(input.workspaceId);
        const role = workspace?.roleOf(input.userId);
        if (workspace === null || role === undefined) throw new WorkspaceNotFound();
        workspace.rename({ name: input.name, by: input.userId, clock: this.deps.clock });
        const events = workspace.pullEvents();
        if (events.length > 0) {
            await this.deps.workspaces.save(workspace);
            await this.deps.events.publishAll(events);
        }
        return { workspace: { id: workspace.id, name: workspace.name }, role };
    }
}
