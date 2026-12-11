import { useShownWorkspace } from '@landed/web-onboarding';
import { useDocumentTitle } from '@landed/web-shell';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { RenameWorkspaceForm } from '../../../features/rename-workspace';
import { WORKSPACE_NAMESPACE } from '../../../shared/i18n/workspace-messages';

export interface WorkspaceSettingsPageProps {
    /** Other domains' settings sections, after General (ADR 0017). */
    readonly sections?: ReactNode;
}

/**
 * `/settings`, the workspace's settings: the `h1` "Workspace settings" and what they cover,
 * then General, the workspace's name with its rename form. Titled "Workspace settings –
 * Landed". The route has loaded the session. Other domains' sections (`sections`, ADR 0017)
 * follow General, e.g. web-assistant's limits of Ask AI.
 */
export function WorkspaceSettingsPage({ sections }: WorkspaceSettingsPageProps = {}) {
    const { t } = useTranslation(WORKSPACE_NAMESPACE);
    const workspace = useShownWorkspace();
    useDocumentTitle(t('settings.title'));

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-1">
                <h1 className="text-h1 tracking-[-0.015em]">{t('settings.heading')}</h1>
                <p className="text-muted-foreground [overflow-wrap:anywhere]">
                    {t('settings.intro', { workspace: workspace.name })}
                </p>
            </div>
            <div className="flex max-w-[47.5rem] min-w-0 flex-col gap-6">
                {workspace.id !== undefined && (
                    <RenameWorkspaceForm
                        workspaceId={workspace.id}
                        name={workspace.name}
                        role={workspace.role}
                    />
                )}
                {sections}
            </div>
        </div>
    );
}
