import type { PagePermission } from '@landed/contracts';
import type { TFunction } from 'i18next';

/**
 * A permission in plain words: "Read tickets in web-app" and what it lets the page see.
 * `projectName` turns a project key into its name when the workspace has it.
 */
export function permissionText(
    t: TFunction,
    permission: PagePermission,
    names: { projectName: (key: string) => string; workerName: string },
): { title: string; detail: string } {
    switch (permission.kind) {
        case 'tickets:read':
            return {
                title: t('permission.ticketsRead', {
                    project: names.projectName(permission.project),
                }),
                detail: t('permission.ticketsReadDetail'),
            };
        case 'runs:read':
            return {
                title: t('permission.runsRead', { project: names.projectName(permission.project) }),
                detail: t('permission.runsReadDetail'),
            };
        case 'worker:http':
            return {
                title: t('permission.workerHttp', {
                    call: `${permission.method} ${permission.path}`,
                    worker: names.workerName,
                }),
                detail: t('permission.workerHttpDetail'),
            };
    }
}
