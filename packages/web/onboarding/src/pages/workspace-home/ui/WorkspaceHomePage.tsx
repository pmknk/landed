import { Badge } from '@landed/design-system';
import { useDocumentTitle } from '@landed/web-shell';
import { Check, UserCheck } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useShownWorkspace } from '../../../entities/workspace';
import { ONBOARDING_NAMESPACE } from '../../../shared/i18n/onboarding-messages';
import { PAGE_HEADING } from '../../../shared/ui/page-gutter';
import { WorkspaceWorkers } from './WorkspaceWorkers';

/** The first letter of the name as its tile shows it; "?" while there is none. */
function initialOf(name: string): string {
    const [first] = Array.from(name.trim());
    return first ? first.toLocaleUpperCase() : '?';
}

/**
 * A drawn pipeline with nothing in it yet, decorative: three steps on a rail, the first two
 * checked, the last a waiting gate.
 */
function EmptyPipeline() {
    return (
        <div aria-hidden="true" className="relative flex h-21 w-40 items-center justify-between">
            <div className="absolute inset-x-3 top-1/2 h-px bg-line-2" />
            <div className="relative flex size-12 items-center justify-center rounded-box border border-line-2 bg-surface">
                <span className="absolute inset-x-2.5 top-3 h-1.5 rounded-[3px] bg-line-2" />
                <span className="absolute top-6 left-2.5 h-1.5 w-4 rounded-[3px] bg-line-2" />
            </div>
            <div className="relative flex size-8 items-center justify-center rounded-full bg-ok text-primary-foreground">
                <Check className="size-4" strokeWidth={2.6} />
            </div>
            <div className="relative flex size-8 items-center justify-center rounded-full border-[1.5px] border-dashed border-warn bg-background text-warn-text">
                <UserCheck className="size-3.5" strokeWidth={2.4} />
            </div>
        </div>
    );
}

/**
 * `/`: the workspace home, for now a welcome. The shown workspace's tile, name and the user's
 * role, the `h1` "Welcome to <workspace>", the workspace's workers, and, once one of them is
 * online, an empty state saying what will show up here; until then a card leading to connect
 * one. Titled "<workspace> – Landed". Drawn in the workspace frame's `main`.
 */
export function WorkspaceHomePage() {
    const { t } = useTranslation(ONBOARDING_NAMESPACE);
    const workspace = useShownWorkspace();
    const emptyHeadingId = useId();
    useDocumentTitle(t('workspaceHome.title', { name: workspace.name }));

    return (
        <div className="m-page mx-auto flex w-full max-w-180 flex-col gap-8 py-6">
            <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                    <span
                        aria-hidden="true"
                        className="inline-flex size-7 items-center justify-center rounded-sm bg-primary font-mono text-[0.75rem] font-bold text-primary-foreground"
                    >
                        {initialOf(workspace.name)}
                    </span>
                    <span className="font-medium [overflow-wrap:anywhere]">{workspace.name}</span>
                    {workspace.role && <Badge>{t(`roles.${workspace.role}`)}</Badge>}
                </div>
                <div className="flex flex-col gap-1.5">
                    <h1 className={PAGE_HEADING}>
                        {t('workspaceHome.heading', { name: workspace.name })}
                    </h1>
                    <p className="text-muted-foreground">{t('workspaceHome.lead')}</p>
                </div>
            </div>
            {workspace.id !== undefined && (
                <WorkspaceWorkers
                    workspaceId={workspace.id}
                    whenOnline={
                        <section
                            aria-labelledby={emptyHeadingId}
                            className="flex flex-col items-center gap-3.5 rounded-panel border border-dashed border-line-3 px-6 py-14 text-center"
                        >
                            <EmptyPipeline />
                            <h2 id={emptyHeadingId} className="mt-2 text-h2">
                                {t('workspaceHome.empty.heading')}
                            </h2>
                            <p className="max-w-105 text-muted-foreground">
                                {t('workspaceHome.empty.text')}
                            </p>
                        </section>
                    }
                />
            )}
        </div>
    );
}
