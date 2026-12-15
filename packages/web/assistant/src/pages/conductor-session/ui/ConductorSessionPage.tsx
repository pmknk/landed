import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ConductorSessionView, Role } from '@landed/contracts';
import { Button } from '@landed/design-system';
import { LoadFailed, useApiClient } from '@landed/web-shell';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { conductorQueries } from '../../../entities/conductor';
import { ConductorChrome, SessionView } from '../../../widgets/conductor';

export interface ConductorSessionPageProps {
    readonly workspaceId: string;
    /** The ticket's key (`FCA-12`) or the session's id. */
    readonly idOrKey: string;
    readonly role: Role | undefined;
    /** The ticket's map as it runs: the route passes the pipeline package's ticket map. */
    readonly renderRunMap: (session: ConductorSessionView) => ReactNode;
    /** The ticket's test drafts and results: the route passes the library's tests panel. */
    readonly renderTicketTests: (session: ConductorSessionView) => ReactNode;
}

/** `/conductor/$key`: one session, full screen, outside the app layout. */
export function ConductorSessionPage({
    workspaceId,
    idOrKey,
    role,
    renderRunMap,
    renderTicketTests,
}: ConductorSessionPageProps) {
    const api = useApiClient();
    const session = useQuery(conductorQueries.detail(api, workspaceId, idOrKey));
    if (session.data === undefined) {
        return (
            <ConductorChrome
                close={
                    <Button variant="ghost" size="icon" aria-label="Back to Landed" asChild>
                        <Link to="/">
                            <X aria-hidden="true" />
                        </Link>
                    </Button>
                }
            >
                <main className="mx-auto flex w-full max-w-[50rem] flex-col gap-4 px-6 pt-10">
                    {session.isError ? (
                        <>
                            <p className="text-body-lg">
                                {idOrKey} has no Conductor session yet.{' '}
                                <Link to="/conductor/new" className="text-link">
                                    Start one
                                </Link>
                            </p>
                            <LoadFailed onRetry={() => void session.refetch()} />
                        </>
                    ) : (
                        <span aria-hidden="true" className="m-skel h-40 w-full rounded-box" />
                    )}
                </main>
            </ConductorChrome>
        );
    }
    const data = session.data;
    return (
        <SessionView
            workspaceId={workspaceId}
            session={data}
            role={role}
            renderRunMap={() => renderRunMap(data)}
            renderTicketTests={() => renderTicketTests(data)}
        />
    );
}
