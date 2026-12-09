import { useSuspenseQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { sessionQueries } from '@landed/web-auth';
import {
    COMMON_NAMESPACE,
    MainLandmark,
    PageFooter,
    PageHeader,
    useApiClient,
    useDocumentTitle,
} from '@landed/web-shell';
import { UserPlus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CreateWorkspaceForm, CreateWorkspaceOutcome } from '../../../features/create-workspace';
import { ONBOARDING_NAMESPACE } from '../../../shared/i18n/onboarding-messages';
import { OnboardingPath } from '../../../shared/config/onboarding-path';
import { ONBOARDING_CARD, ONBOARDING_PAGE, PAGE_HEADING } from '../../../shared/ui/page-gutter';

export interface CreateWorkspacePageProps {
    /** Another domain's actions for the footer, filled in by `apps/web` (ADR 0017). */
    readonly footerActions?: ReactNode;
}

/**
 * `/onboarding/workspace` (TRD R2–R4, R7–R9): the page header with the signed-in email, `main` with the
 * one `h1` "Create your workspace", its lead, the form and, under a rule, the line telling
 * people who should join an existing workspace to ask its admin (plain text: TRD Q16), in one
 * card of at most 560 px over a dot grid, and the page footer with the footer actions. The
 * title starts with "Error: " while the form shows its banner. Once the workspace is created
 * the app goes on to connect a worker (`/onboarding/worker`); when the user had one already, to
 * the workspace home (`/`); either replaces this page in the history. The route has loaded the session; its loading and error
 * states are the route's.
 */
export function CreateWorkspacePage({ footerActions }: CreateWorkspacePageProps) {
    const { t } = useTranslation(ONBOARDING_NAMESPACE);
    const router = useRouter();
    const { data: session } = useSuspenseQuery(sessionQueries.currentSession(useApiClient()));
    const [failed, setFailed] = useState(false);
    const title = t('createWorkspace.title');
    useDocumentTitle(failed ? t('errorTitle', { ns: COMMON_NAMESPACE, title }) : title);

    /**
     * A new workspace goes on to connecting a worker, the next step; one created meanwhile (a
     * `409`, another tab) to the workspace home, which offers the step too.
     */
    function goOn(outcome: CreateWorkspaceOutcome): void {
        const href =
            outcome === CreateWorkspaceOutcome.Created
                ? OnboardingPath.ConnectWorker
                : OnboardingPath.WorkspaceHome;
        void router.navigate({ href, replace: true });
    }

    return (
        <div className={ONBOARDING_PAGE}>
            <PageHeader email={session.user.email} />
            <MainLandmark className="flex flex-1 items-center justify-center">
                <div className={`${ONBOARDING_CARD} gap-7`}>
                    <div className="flex flex-col gap-1.5">
                        <h1 className={PAGE_HEADING}>{t('createWorkspace.heading')}</h1>
                        <p className="text-muted-foreground">{t('createWorkspace.lead')}</p>
                    </div>
                    <CreateWorkspaceForm
                        email={session.user.email}
                        name={session.user.name}
                        onCreated={goOn}
                        onFailureChange={setFailed}
                    />
                    <p className="flex items-start gap-2.5 border-t border-line pt-5 text-small leading-[1.125rem] text-muted-foreground">
                        <UserPlus aria-hidden="true" className="mt-px size-[0.9375rem] shrink-0" />
                        <span>{t('createWorkspace.joinInstead')}</span>
                    </p>
                </div>
            </MainLandmark>
            <PageFooter actions={footerActions} />
        </div>
    );
}
