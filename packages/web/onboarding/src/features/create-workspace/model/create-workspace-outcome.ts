/** How the user came to have a workspace once the form hands over. */
export const CreateWorkspaceOutcome = {
    /** `201`: the workspace was created now, so its setup goes on (step 2). */
    Created: 'created',
    /** `409 AlreadyInAWorkspace`: they had one already (a double submit, another tab). */
    AlreadyInAWorkspace: 'already-in-a-workspace',
} as const;
export type CreateWorkspaceOutcome =
    (typeof CreateWorkspaceOutcome)[keyof typeof CreateWorkspaceOutcome];
