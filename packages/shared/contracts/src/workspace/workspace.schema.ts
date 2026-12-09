import { z } from 'zod';

// Workspace contracts shared by the web app and the API. Schemas set no messages: every
// refusal is identified by its zod issue code, path and params.

export const Role = z.enum(['Owner', 'Admin', 'Member']);
export type Role = z.infer<typeof Role>;

export const WorkspaceId = z.uuid();
export type WorkspaceId = z.infer<typeof WorkspaceId>;

/** The longest workspace name, counted after trimming. */
export const MAX_WORKSPACE_NAME_LENGTH = 100;

export const WorkspaceName = z.string().trim().min(1).max(MAX_WORKSPACE_NAME_LENGTH);

/** `POST /api/workspaces`: the name only; the creator is the session's user. */
export const CreateWorkspaceInput = z.object({ name: WorkspaceName });
export type CreateWorkspaceInput = z.infer<typeof CreateWorkspaceInput>;

/**
 * `PATCH /api/workspaces/:workspaceId`: the workspace's new name, by the rule a new workspace's
 * name follows. Only an Owner or an Admin may rename.
 */
export const RenameWorkspaceInput = z.object({ name: WorkspaceName });
export type RenameWorkspaceInput = z.infer<typeof RenameWorkspaceInput>;

/** One membership: a workspace and the user's role in it (`CurrentSession.memberships`). */
export const WorkspaceMembership = z.object({
    workspace: z.object({
        id: WorkspaceId,
        name: z.string(),
    }),
    role: Role,
});
export type WorkspaceMembership = z.infer<typeof WorkspaceMembership>;

/** The `201` of `POST /api/workspaces`: the creator's new membership. */
export const CreatedWorkspace = WorkspaceMembership;
export type CreatedWorkspace = z.infer<typeof CreatedWorkspace>;

/** The `200` of `PATCH /api/workspaces/:workspaceId`: the renamed workspace and the caller's role. */
export const RenamedWorkspace = WorkspaceMembership;
export type RenamedWorkspace = z.infer<typeof RenamedWorkspace>;

/**
 * The codes the workspace endpoints answer with besides the shared ones: `WorkspaceNotFound`
 * (404) for a workspace that does not exist or a caller who is not its member, one answer for
 * both; `NotAllowedForRole` (403) for a member whose role may not do what was asked.
 */
export const WorkspaceErrorCode = z.enum([
    'AlreadyInAWorkspace',
    'WorkspaceNotFound',
    'NotAllowedForRole',
]);
export type WorkspaceErrorCode = z.infer<typeof WorkspaceErrorCode>;
