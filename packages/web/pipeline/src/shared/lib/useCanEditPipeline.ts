import { Role } from '@landed/contracts';
import { useShownWorkspace } from '@landed/web-onboarding';

/** The roles that may change a pipeline; the API checks it too. */
const EDITING_ROLES: readonly Role[] = [Role.enum.Owner, Role.enum.Admin];

/** Whether the signed-in person may change the workspace's pipelines. */
export function useCanEditPipeline(): boolean {
    const { role } = useShownWorkspace();
    return role !== undefined && EDITING_ROLES.includes(role);
}
