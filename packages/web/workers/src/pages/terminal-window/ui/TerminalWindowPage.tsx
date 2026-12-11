import { useQuery } from '@tanstack/react-query';
import { COMMON_NAMESPACE, useApiClient, useDocumentTitle } from '@landed/web-shell';
import { useTranslation } from 'react-i18next';
import { workerQueries } from '../../../entities/worker';
import { TerminalView } from '../../../features/terminal';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';

export interface TerminalWindowPageProps {
    readonly workspaceId: string;
    readonly workerId: string;
    readonly sessionId: string;
}

/**
 * `/terminal/$workerId/$sessionId`: one terminal alone in its window ("Open in a new window"),
 * with its bar and status line and nothing else. Opening it here moves the session from the
 * worker page, which says so and offers "Show here".
 */
export function TerminalWindowPage({ workspaceId, workerId, sessionId }: TerminalWindowPageProps) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const terminals = useQuery(workerQueries.terminals(api, workspaceId, workerId));
    const session = terminals.data?.sessions.find(({ id }) => id === sessionId);
    useDocumentTitle(session ? t('terminal.windowTitle', { label: session.label }) : t('title'));

    return (
        <main className="flex h-dvh flex-col bg-[#0d0e10]">
            <h1 className="sr-only">{session ? session.label : t('terminal.panelEmpty')}</h1>
            {session ? (
                <TerminalView
                    workspaceId={workspaceId}
                    workerId={workerId}
                    session={session}
                    showOpenWindow={false}
                    onEnded={() => window.close()}
                />
            ) : (
                <p className="m-auto text-[#a8acb3]">
                    {terminals.isPending ? tCommon('pending') : t('terminal.state.ended')}
                </p>
            )}
        </main>
    );
}
