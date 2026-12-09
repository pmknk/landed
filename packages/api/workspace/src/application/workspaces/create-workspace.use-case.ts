import type { Clock, EventBus, IdGenerator } from '@landed/kernel';
import { Role, type CreatedWorkspace } from '@landed/contracts';
import { assertBelongsToNoWorkspace } from '../../domain/workspace/first-workspace';
import { Workspace } from '../../domain/workspace/workspace.aggregate';
import type { WorkspaceTransaction } from '../../domain/ports/workspace-transaction';

/**
 * A signed-in user with no membership creates a workspace and becomes its Owner. The
 * membership check and the save run in one transaction, one per user at a time, so a repeated
 * or simultaneous request is refused with `AlreadyInAWorkspace`. The creation is published
 * after the save.
 */
export class CreateWorkspace {
    constructor(
        private readonly deps: {
            transaction: WorkspaceTransaction;
            ids: IdGenerator;
            clock: Clock;
            events: EventBus;
        },
    ) {}

    async execute(input: { userId: string; name: string }): Promise<CreatedWorkspace> {
        const workspace = await this.deps.transaction.runForUser(
            input.userId,
            async ({ workspaces, memberships }) => {
                assertBelongsToNoWorkspace(await memberships.listByUser(input.userId));
                const created = Workspace.create({
                    id: this.deps.ids.next(),
                    name: input.name,
                    createdBy: input.userId,
                    clock: this.deps.clock,
                });
                await workspaces.save(created);
                return created;
            },
        );
        await this.deps.events.publishAll(workspace.pullEvents());
        return {
            workspace: { id: workspace.id, name: workspace.name },
            role: Role.enum.Owner,
        };
    }
}
