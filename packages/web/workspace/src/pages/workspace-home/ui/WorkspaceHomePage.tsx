import { useCurrentSession } from '@landed/web-auth';
import { useShownWorkspace } from '@landed/web-onboarding';
import { useDocumentTitle } from '@landed/web-shell';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { WORKSPACE_NAMESPACE } from '../../../shared/i18n/workspace-messages';
import { delay } from '../../../shared/ui/motion';

export interface WorkspaceHomePageProps {
    /**
     * Another domain's notice, drawn right after the welcome, filled in by `apps/web`: web-workers'
     * "No worker connected" while no worker is online (ADR 0017).
     */
    readonly workerNotice?: ReactNode;
    /** Another domain's "Workers" panel, beside "Projects" (web-workers', ADR 0017). */
    readonly workers?: ReactNode;
    /** Another domain's "Projects" panel, beside "Workers" (web-projects', ADR 0017). */
    readonly projects?: ReactNode;
}

/** The part of the day a greeting names, by the hour. */
function partOfDay(hour: number): 'morning' | 'afternoon' | 'evening' {
    if (hour < 12) return 'morning';
    if (hour < 18) return 'afternoon';
    return 'evening';
}

/** The person's first name, as a greeting uses it; nothing when the name is empty. */
function firstNameOf(name: string): string {
    return name.trim().split(/\s+/)[0] ?? '';
}

/**
 * `/`, the workspace home, in the workspace frame's panel: the one `h1` "Welcome to
 * <workspace>" (wrapped, never cut off) with a greeting and what to do first; the worker notice
 * slot; then, side by side when there is room, the workers and the projects panel slots. Its blocks rise in one after another.
 * Titled "<workspace> – Landed". The route has loaded the session.
 */
export function WorkspaceHomePage({ workerNotice, workers, projects }: WorkspaceHomePageProps) {
    const { t } = useTranslation(WORKSPACE_NAMESPACE);
    const { name } = useShownWorkspace();
    const { data: session } = useCurrentSession();
    useDocumentTitle(t('home.title', { name }));

    const firstName = firstNameOf(session.user.name);
    const part = partOfDay(new Date().getHours());
    const greeting = firstName
        ? t(`home.greeting.${part}`, { name: firstName })
        : t(`home.greetingWithoutName.${part}`);

    return (
        <div className="flex flex-col gap-7">
            <div className="flex min-w-0 flex-col gap-1">
                <h1 className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]">
                    {t('home.heading', { name })}
                </h1>
                <p className="text-muted-foreground">
                    {greeting} · {t('home.lead')}
                </p>
            </div>
            {workerNotice}
            <div
                className="m-rise grid grid-cols-[repeat(auto-fit,minmax(min(100%,23.75rem),1fr))] items-start gap-4"
                style={delay(4)}
            >
                {workers}
                {projects}
            </div>
        </div>
    );
}
