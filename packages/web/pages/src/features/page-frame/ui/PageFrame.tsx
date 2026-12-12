import { useQuery } from '@tanstack/react-query';
import type { PagePermission, PageSummary } from '@landed/contracts';
import { projectQueries } from '@landed/web-projects';
import { useApiClient } from '@landed/web-shell';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { pageQueries } from '../../../entities/page';
import { PAGES_NAMESPACE } from '../../../shared/i18n/pages-messages';
import { answer, BridgeRefusal, isBridgeRequest } from '../lib/bridge';

export interface PageFrameProps {
    readonly workspaceId: string;
    readonly page: PageSummary;
    /** Shows the version waiting for approval (for who may edit or review it). */
    readonly pending?: boolean;
    readonly className?: string;
}

/** The most requests a frame may have unanswered at once. */
const MAX_IN_FLIGHT = 20;

/**
 * A page in a sandboxed frame: `sandbox="allow-scripts"` without `allow-same-origin`, so it
 * has an opaque origin, no cookies and no storage; its files come from a short-lived signed
 * address with a strict CSP (no network). It reaches data only through the bridge here, which
 * answers what the approved permissions allow (the waiting version's in a preview), as the
 * viewer may see it.
 */
export function PageFrame({ workspaceId, page, pending = false, className }: PageFrameProps) {
    const { t } = useTranslation(PAGES_NAMESPACE);
    const api = useApiClient();
    const frame = useRef<HTMLIFrameElement>(null);
    const address = useQuery(pageQueries.frame(api, workspaceId, page.id, pending));
    const projects = useQuery(projectQueries.list(api, workspaceId)).data?.projects;
    const permissions: readonly PagePermission[] = pending
        ? (page.pendingPermissions ?? page.permissions)
        : page.permissions;

    useEffect(() => {
        let inFlight = 0;
        const onMessage = (event: MessageEvent) => {
            const target = frame.current?.contentWindow;
            // Only the frame's own messages: its origin is opaque ("null").
            if (!target || event.source !== target || !isBridgeRequest(event.data)) return;
            const request = event.data;
            const reply = (body: { ok: true; data: unknown } | { ok: false; error: string }) =>
                target.postMessage({ type: 'landed:response', id: request.id, ...body }, '*');
            if (inFlight >= MAX_IN_FLIGHT) {
                reply({ ok: false, error: 'Too many requests at once.' });
                return;
            }
            inFlight += 1;
            answer({ api, workspaceId, projects: projects ?? [], permissions }, request)
                .then((data) => reply({ ok: true, data }))
                .catch((error: unknown) =>
                    reply({
                        ok: false,
                        error:
                            error instanceof BridgeRefusal
                                ? error.message
                                : 'Landed could not answer.',
                    }),
                )
                .finally(() => {
                    inFlight -= 1;
                });
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, [api, permissions, projects, workspaceId]);

    if (!address.data || !projects) {
        return (
            <div className={className} aria-busy="true">
                <span aria-hidden="true" className="m-skel block h-full min-h-64 w-full" />
            </div>
        );
    }
    return (
        <iframe
            ref={frame}
            key={address.data.url}
            title={t('frame.title', { title: page.title })}
            src={address.data.url}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            className={`block w-full border-0 bg-white ${className ?? ''}`}
        />
    );
}
