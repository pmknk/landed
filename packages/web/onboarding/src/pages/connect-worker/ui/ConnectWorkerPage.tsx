import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import type { IssuedWorkerToken, WorkerSummary } from '@landed/contracts';
import { Button, CodeBlock, Spinner } from '@landed/design-system';
import { sessionQueries } from '@landed/web-auth';
import {
    LoadFailed,
    MainLandmark,
    PageFooter,
    PageHeader,
    useApiClient,
    useDocumentTitle,
} from '@landed/web-shell';
import { Check, Terminal } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { shownVersion, workerQueries } from '../../../entities/worker';
import { useShownWorkspace } from '../../../entities/workspace';
import { useWorkerToken, WorkerTokenPanel } from '../../../features/issue-worker-token';
import { OnboardingPath } from '../../../shared/config/onboarding-path';
import { ONBOARDING_NAMESPACE } from '../../../shared/i18n/onboarding-messages';
import {
    ONBOARDING_PAGE,
    ONBOARDING_WIDE_CARD,
    PAGE_HEADING,
} from '../../../shared/ui/page-gutter';
import { isConnected, watchedWorker } from '../lib/watched-worker';
import { workerApiOrigin, workerCommand } from '../lib/worker-command';

/** How often the list is read while the step waits for the worker's first hello. */
const POLL_INTERVAL_MS = 3_000;

export interface ConnectWorkerPageProps {
    /** Another domain's actions for the footer, filled in by `apps/web` (ADR 0017). */
    readonly footerActions?: ReactNode;
}

/**
 * `/onboarding/worker`, right after the workspace is created and never forced: the page
 * header, `main` with the one `h1` "Connect a worker", its lead and three steps (the token,
 * the command that starts a worker with it, and the worker's status), "Continue" once it is
 * online and "I'll do this later" all along, both to the workspace home; then the page
 * footer. Drawn as the create-workspace step, in a wider card. The route has loaded the
 * session and lets only a person with a workspace in.
 */
export function ConnectWorkerPage({ footerActions }: ConnectWorkerPageProps) {
    const { t } = useTranslation(ONBOARDING_NAMESPACE);
    const { data: session } = useSuspenseQuery(sessionQueries.currentSession(useApiClient()));
    const workspace = useShownWorkspace();
    useDocumentTitle(t('connectWorker.title'));

    return (
        <div className={ONBOARDING_PAGE}>
            <PageHeader email={session.user.email} />
            <MainLandmark className="flex flex-1 items-center justify-center">
                <div className={`${ONBOARDING_WIDE_CARD} gap-7`}>
                    <div className="flex flex-col gap-1.5">
                        <h1 className={PAGE_HEADING}>{t('connectWorker.heading')}</h1>
                        <p className="text-muted-foreground">{t('connectWorker.lead')}</p>
                    </div>
                    {workspace.id !== undefined && (
                        <ConnectWorkerSteps workspaceId={workspace.id} />
                    )}
                </div>
            </MainLandmark>
            <PageFooter actions={footerActions} />
        </div>
    );
}

/**
 * The three steps and the way on. The list is read every 3 s while the page is open and the
 * watched worker is not online; the token stays in this component's state only.
 */
function ConnectWorkerSteps({ workspaceId }: { readonly workspaceId: string }) {
    const { t } = useTranslation(ONBOARDING_NAMESPACE);
    const router = useRouter();
    const api = useApiClient();
    const [issued, setIssued] = useState<IssuedWorkerToken | null>(null);
    const list = useQuery({
        ...workerQueries.list(api, workspaceId),
        refetchInterval: (query) =>
            isConnected(query.state.data?.workers, issued) ? false : POLL_INTERVAL_MS,
    });
    const workers = list.data?.workers;
    const token = useWorkerToken({ workspaceId, workers, issued, onIssued: setIssued });
    const watched = watchedWorker(workers, issued);
    const connected = isConnected(workers, issued);
    const command = workerCommand({
        token: issued?.token ?? t('connectWorker.command.tokenPlaceholder'),
        api: workerApiOrigin(window.location.origin),
    });

    function goHome(): void {
        void router.navigate({ href: OnboardingPath.WorkspaceHome });
    }

    return (
        <>
            <ol className="flex flex-col">
                <Step number={1} done={connected} title={t('connectWorker.token.heading')}>
                    {list.isError && workers === undefined ? (
                        <LoadFailed onRetry={() => void list.refetch()} />
                    ) : connected && issued === null ? (
                        // A worker is online already: its token is not offered again here, as
                        // replacing it would stop that worker.
                        <p className="text-muted-foreground">
                            {t('connectWorker.token.alreadyConnected')}
                        </p>
                    ) : (
                        <WorkerTokenPanel
                            issued={issued}
                            hasWorkers={workers === undefined ? undefined : workers.length > 0}
                            token={token}
                        />
                    )}
                </Step>
                <Step number={2} done={connected} title={t('connectWorker.command.heading')}>
                    <p className="text-muted-foreground">{t('connectWorker.command.text')}</p>
                    <CodeBlock
                        code={command}
                        label={t('connectWorker.command.label')}
                        copyLabel={t('copy.copy')}
                        copiedLabel={t('copy.copied')}
                        copyFailedLabel={t('copy.failed')}
                    />
                    <p className="flex items-start gap-2 text-small text-muted-foreground">
                        <Terminal aria-hidden="true" className="mt-px size-3.5 shrink-0" />
                        <span>{t('connectWorker.command.note')}</span>
                    </p>
                </Step>
                <Step number={3} done={connected} title={t('connectWorker.status.heading')} last>
                    <div aria-live="polite">
                        {connected && watched ? (
                            <Connected worker={watched} />
                        ) : (
                            <p className="flex min-h-14 items-center gap-3 rounded-box border border-dashed border-line-3 px-4 py-3">
                                <Spinner className="size-4 shrink-0 text-muted-foreground" />
                                <span className="flex flex-col">
                                    <span className="font-medium">
                                        {t('connectWorker.status.waiting')}
                                    </span>
                                    <span className="text-small text-muted-foreground">
                                        {t('connectWorker.status.waitingHint')}
                                    </span>
                                </span>
                            </p>
                        )}
                    </div>
                </Step>
            </ol>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-line pt-5">
                <Link to={OnboardingPath.WorkspaceHome} className="text-small">
                    {t('connectWorker.later')}
                </Link>
                {connected && (
                    <Button type="button" size="lg" onClick={goHome} className="m-scale">
                        {t('connectWorker.continue')}
                        <span aria-hidden="true" className="arr">
                            →
                        </span>
                    </Button>
                )}
            </div>
        </>
    );
}

interface StepProps {
    readonly number: number;
    readonly title: string;
    /** Every step is done once the worker is online: its number turns into a check. */
    readonly done: boolean;
    /** The last step draws no rail below its number. */
    readonly last?: boolean;
    readonly children: ReactNode;
}

/** One step: its number on a rail (decorative; the list numbers it), its `h2`, its content. */
function Step({ number, title, done, last = false, children }: StepProps) {
    return (
        <li className="relative grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-3.5">
            <span
                aria-hidden="true"
                className={`relative z-1 inline-flex size-6 items-center justify-center rounded-full font-mono text-[0.6875rem] font-bold transition-colors duration-(--t-slow) ${
                    done ? 'bg-ok text-primary-foreground' : 'bg-muted-bg text-text-2'
                }`}
            >
                {done ? <Check className="m-scale size-3.5" strokeWidth={3} /> : number}
            </span>
            {!last && (
                <span
                    aria-hidden="true"
                    className="absolute top-7 bottom-1 left-3 w-px -translate-x-1/2 bg-line"
                />
            )}
            <div className={`flex min-w-0 flex-col gap-2.5 ${last ? '' : 'pb-7'}`}>
                <h2 className="text-h2 leading-6">{title}</h2>
                {children}
            </div>
        </li>
    );
}

/** The success state: a check, "Connected:" and where the worker runs. Scales in. */
function Connected({ worker }: { readonly worker: WorkerSummary }) {
    const { t } = useTranslation(ONBOARDING_NAMESPACE);
    const details = worker.host
        ? [worker.host.hostname, worker.host.os, shownVersion(worker.host.version)].join(' · ')
        : worker.name;
    return (
        <p className="m-scale flex min-h-14 items-center gap-3 rounded-box border border-ok-line bg-ok-bg px-4 py-3 text-ok-text">
            <span
                aria-hidden="true"
                className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-ok text-primary-foreground"
            >
                <Check className="size-3.5" strokeWidth={3} />
            </span>
            <span className="font-medium [overflow-wrap:anywhere]">
                {t('connectWorker.status.connected', { details })}
            </span>
        </p>
    );
}
