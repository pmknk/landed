// What the create-workspace form makes of a failed `POST /api/workspaces` (TRD API &
// contracts): a workspace that already exists leads on, the issues a 400 or 422 names on the name
// mark the field, an ended session is the session watcher's, and anything else is the banner,
// so a person is never left without an answer.
import { WorkspaceErrorCode } from '@landed/contracts';
import { ApiError, ApiErrorKind, type FieldIssue } from '@landed/web-shell';
import { isCreateWorkspaceField } from './create-workspace.form';

/** What went wrong with a creation, as the form handles it. */
export const CreateWorkspaceFailureKind = {
    /** The user already has a workspace (a double submit, another tab): go on to it. */
    AlreadyInAWorkspace: 'already-in-a-workspace',
    /** The API refused the name: shown on the field. */
    InvalidName: 'invalid-name',
    /** The session ended or is gone: `watchSessionEnd` leads to sign-in. */
    SessionEnded: 'session-ended',
    /** Anything else: the banner, "We couldn't create your workspace". */
    NotCreated: 'not-created',
} as const;
export type CreateWorkspaceFailureKind =
    (typeof CreateWorkspaceFailureKind)[keyof typeof CreateWorkspaceFailureKind];

export type CreateWorkspaceFailure =
    | { readonly kind: typeof CreateWorkspaceFailureKind.AlreadyInAWorkspace }
    | {
          readonly kind: typeof CreateWorkspaceFailureKind.InvalidName;
          readonly issues: readonly FieldIssue[];
      }
    | { readonly kind: typeof CreateWorkspaceFailureKind.SessionEnded }
    | { readonly kind: typeof CreateWorkspaceFailureKind.NotCreated };

const NOT_CREATED: CreateWorkspaceFailure = { kind: CreateWorkspaceFailureKind.NotCreated };

const HttpStatus = {
    BadRequest: 400,
    Unauthorized: 401,
    Conflict: 409,
    UnprocessableEntity: 422,
} as const;

/** What the form does for an error the creation request threw. */
export function createWorkspaceFailure(error: unknown): CreateWorkspaceFailure {
    if (!(error instanceof ApiError) || error.kind !== ApiErrorKind.Http) return NOT_CREATED;
    const { status, code, fieldIssues } = error;
    if (status === HttpStatus.Unauthorized)
        return { kind: CreateWorkspaceFailureKind.SessionEnded };
    if (status === HttpStatus.Conflict && code === WorkspaceErrorCode.enum.AlreadyInAWorkspace) {
        return { kind: CreateWorkspaceFailureKind.AlreadyInAWorkspace };
    }
    if (status === HttpStatus.BadRequest || status === HttpStatus.UnprocessableEntity) {
        const issues = fieldIssues.filter(({ path: [field] }) => isCreateWorkspaceField(field));
        if (issues.length > 0) return { kind: CreateWorkspaceFailureKind.InvalidName, issues };
    }
    return NOT_CREATED;
}
