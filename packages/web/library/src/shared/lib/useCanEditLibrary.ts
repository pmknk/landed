import { Role } from '@landed/contracts';
import { useShownWorkspace } from '@landed/web-onboarding';

/** The roles that may change agents and skills; the API checks it too. */
const EDITING_ROLES: readonly Role[] = [Role.enum.Owner, Role.enum.Admin];

/** Whether the signed-in person may create, edit and delete the workspace's agents and skills. */
export function useCanEditLibrary(): boolean {
    const { role } = useShownWorkspace();
    return role !== undefined && EDITING_ROLES.includes(role);
}
