import { useSuspenseQuery } from '@tanstack/react-query';
import { sessionQueries } from '@landed/web-auth';
import { MainLandmark, PageFooter, PageHeader, useApiClient } from '@landed/web-shell';
import type { ReactNode } from 'react';
import { WORKSPACE_PAGE } from '../../../shared/ui/page-gutter';

export interface WorkspaceFrameProps {
    /** Another domain's actions for the header, filled in by `apps/web` (ADR 0017). */
    readonly accountActions?: ReactNode;
    /** The page, drawn in the frame's `main`. */
    readonly children: ReactNode;
}

/**
 * The frame around every page of a user with a workspace, filled from the session: the page
 * header with the user's email, the theme switch and the account actions (Sign out), the page
 * in `main`, and the page footer. Drawn as the onboarding pages are, without their dot grid;
 * the workspace navigation comes with the pages it leads to. The route has loaded the
 * session; its loading and error states are the route's.
 */
export function WorkspaceFrame({ accountActions, children }: WorkspaceFrameProps) {
    const { data: session } = useSuspenseQuery(sessionQueries.currentSession(useApiClient()));

    return (
        <div className={WORKSPACE_PAGE}>
            <PageHeader email={session.user.email} actions={accountActions} />
            <MainLandmark className="flex flex-1 flex-col">{children}</MainLandmark>
            <PageFooter />
        </div>
    );
}
