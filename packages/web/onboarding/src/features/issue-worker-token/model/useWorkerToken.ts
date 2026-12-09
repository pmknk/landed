import type { IssuedWorkerToken, WorkerSummary } from '@landed/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ONBOARDING_NAMESPACE } from '../../../shared/i18n/onboarding-messages';
import { useCreateWorker, useReplaceWorkerToken } from '../api/issue-worker-token.mutations';
import { suggestWorkerName } from './suggest-worker-name';
import { workerToReissue } from './worker-to-reissue';

export interface WorkerTokenOptions {
    readonly workspaceId: string;
    /** The workspace's workers as last read; undefined until the first answer. */
    readonly workers: readonly WorkerSummary[] | undefined;
    /** The token this page holds, in memory only: never stored, never in the address. */
    readonly issued: IssuedWorkerToken | null;
    readonly onIssued: (issued: IssuedWorkerToken) => void;
}

export interface WorkerToken {
    /** The workspace's first worker, and so its token, is being created. */
    readonly creating: boolean;
    /** A worker's token is being replaced. */
    readonly replacing: boolean;
    /** The last attempt failed (anything but an ended session, which leads to sign-in). */
    readonly failed: boolean;
    /**
     * Creates a worker when the workspace has none, else replaces the token of the worker
     * `workerToReissue` picks. Resolves to whether a token was issued.
     */
    readonly issue: () => Promise<boolean>;
}

/**
 * A worker token for this page: once the worker list is read and the workspace has no worker,
 * the first one is created by itself, named after the browser's platform. A ref guards that
 * creation, so React StrictMode's second effect run, a later empty read or a re-render never
 * creates a second worker. A workspace that already has a worker gets no new one: `issue`
 * replaces the token, when the person asks for it.
 */
export function useWorkerToken({
    workspaceId,
    workers,
    issued,
    onIssued,
}: WorkerTokenOptions): WorkerToken {
    const { t } = useTranslation(ONBOARDING_NAMESPACE);
    const { mutateAsync: createWorker, isPending: creating } = useCreateWorker(workspaceId);
    const { mutateAsync: replaceToken, isPending: replacing } = useReplaceWorkerToken(workspaceId);
    const [failed, setFailed] = useState(false);
    const autoCreateStarted = useRef(false);

    async function issue(): Promise<boolean> {
        if (workers === undefined) return false;
        setFailed(false);
        const target = workerToReissue(workers);
        try {
            onIssued(
                target
                    ? await replaceToken(target.id)
                    : await createWorker({ name: suggestWorkerName(navigator, t) }),
            );
            return true;
        } catch {
            setFailed(true);
            return false;
        }
    }
    // The effect below runs the latest `issue`, not the one of the render that started it.
    const issueRef = useRef(issue);
    useEffect(() => {
        issueRef.current = issue;
    });

    const noWorkerYet = workers !== undefined && workers.length === 0;
    useEffect(() => {
        if (!noWorkerYet || issued !== null || autoCreateStarted.current) return;
        autoCreateStarted.current = true;
        void issueRef.current();
    }, [issued, noWorkerYet]);

    return { creating, replacing, failed, issue };
}
