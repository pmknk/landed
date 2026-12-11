import { Role } from '@landed/contracts';

/** The roles that may change the library, a project's settings and its pipelines; the API checks it too. */
const EDITING_ROLES: readonly Role[] = [Role.enum.Owner, Role.enum.Admin];

/** Whether a person with `role` may apply a suggestion that changes the workspace. */
export const canEditLibrary = (role: Role | undefined): boolean =>
    role !== undefined && EDITING_ROLES.includes(role);
