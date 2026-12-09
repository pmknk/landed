import { WorkspaceId } from '@landed/contracts';
import type { WorkspaceRepository } from '../../domain/ports/workspace.repository';

/** A workspace as other contexts read it: its id and name. */
export interface WorkspaceOverview {
    readonly id: string;
    readonly name: string;
}

/** The workspace with this id; null when there is none or the id is not a workspace id. */
export class GetWorkspace {
    constructor(private readonly deps: { workspaces: WorkspaceRepository }) {}

    async execute(input: { workspaceId: string }): Promise<WorkspaceOverview | null> {
        // Postgres would fail on a malformed id with its own error (22P02).
        if (!WorkspaceId.safeParse(input.workspaceId).success) return null;
        const workspace = await this.deps.workspaces.get(input.workspaceId);
        return workspace === null ? null : { id: workspace.id, name: workspace.name };
    }
}
