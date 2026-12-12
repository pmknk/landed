import { useCurrentSession } from '@landed/web-auth';
import { useShownWorkspace } from '@landed/web-onboarding';
import {
    AppLayout,
    type AppLayoutDock,
    type AppLayoutProps,
    type BreadcrumbLevel,
    type NavigationSection,
} from '@landed/web-shell';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { WORKSPACE_NAMESPACE } from '../../../shared/i18n/workspace-messages';

export interface WorkspaceFrameProps {
    /** Another domain's actions for the account menu, filled in by `apps/web` (ADR 0017). */
    readonly accountActions?: ReactNode;
    /** The breadcrumb after the workspace on a page below a workspace page. */
    readonly breadcrumb?: readonly BreadcrumbLevel[];
    /** Other domains' sections of the navigation, e.g. web-projects' "Your projects" (ADR 0017). */
    readonly navigationSections?: readonly NavigationSection[];
    /** Other domains' counts after workspace pages' names, e.g. the Inbox's open items. */
    readonly pageBadges?: AppLayoutProps['pageBadges'];
    /** Other domains' counts in the workspace menu, e.g. how many projects there are. */
    readonly menuCounts?: AppLayoutProps['menuCounts'];
    /** Another domain's docked panel, e.g. web-assistant's "Ask AI" (ADR 0017). */
    readonly dock?: AppLayoutDock;
    /** The page, drawn in the frame's `main`. */
    readonly children: ReactNode;
}

/**
 * The shell's workspace frame filled from the session: the shown workspace, the user's role in
 * it by name, and the user's name and email. It reads the session query, so a rename shows in
 * the sidebar as soon as the session is read again. The route has loaded the session; its
 * loading and error states are the route's.
 */
export function WorkspaceFrame({
    accountActions,
    breadcrumb,
    navigationSections,
    pageBadges,
    menuCounts,
    dock,
    children,
}: WorkspaceFrameProps) {
    const { t } = useTranslation(WORKSPACE_NAMESPACE);
    const { data: session } = useCurrentSession();
    const workspace = useShownWorkspace();

    return (
        <AppLayout
            workspaceName={workspace.name}
            roleLabel={workspace.role ? t(`roles.${workspace.role}`) : ''}
            userName={session.user.name}
            userEmail={session.user.email}
            accountActions={accountActions}
            breadcrumb={breadcrumb}
            navigationSections={navigationSections}
            pageBadges={pageBadges}
            menuCounts={menuCounts}
            dock={dock}
        >
            {children}
        </AppLayout>
    );
}
