import type { IssuedWorkerToken } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    AlertTitle,
    Button,
    CodeBlock,
    Spinner,
} from '@landed/design-system';
import { COMMON_NAMESPACE, useFocusAfterRender } from '@landed/web-shell';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ONBOARDING_NAMESPACE } from '../../../shared/i18n/onboarding-messages';
import type { WorkerToken } from '../model/useWorkerToken';

export interface WorkerTokenPanelProps {
    /** The token this page holds, if any. */
    readonly issued: IssuedWorkerToken | null;
    /** Whether the workspace has a worker, once the list is read; undefined until then. */
    readonly hasWorkers: boolean | undefined;
    readonly token: WorkerToken;
}

/** A muted line with a small icon before it. */
const NOTE = 'flex items-start gap-2 text-small text-muted-foreground';
const NOTE_ICON = 'mt-px size-3.5 shrink-0';

/**
 * Step 1 of connecting a worker: the token. Held in memory, it shows once in a code block
 * with Copy and a note to keep it secret. Without one, while the first worker is being made,
 * it says so; a workspace that has a worker already says its token was shown once and offers
 * "Create a new token" (which replaces the newest waiting worker's, else the newest's). A
 * failure says so with "Try again". After a press, focus goes to the new token or the failure.
 */
export function WorkerTokenPanel({ issued, hasWorkers, token }: WorkerTokenPanelProps) {
    const { t } = useTranslation(ONBOARDING_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const focusAfterRender = useFocusAfterRender();
    const codeRef = useRef<HTMLElement>(null);
    const failureRef = useRef<HTMLDivElement>(null);

    async function issueAgain(): Promise<void> {
        const done = await token.issue();
        focusAfterRender(() => (done ? codeRef.current : failureRef.current));
    }

    if (issued) {
        return (
            <div className="flex flex-col gap-2">
                <CodeBlock
                    ref={codeRef}
                    tabIndex={-1}
                    code={issued.token}
                    label={t('connectWorker.token.label', { name: issued.worker.name })}
                    copyLabel={t('copy.copy')}
                    copiedLabel={t('copy.copied')}
                    copyFailedLabel={t('copy.failed')}
                    className="outline-none"
                />
                <p className={NOTE}>
                    <ShieldCheck aria-hidden="true" className={NOTE_ICON} />
                    <span>{t('connectWorker.token.note')}</span>
                </p>
            </div>
        );
    }

    if (token.failed) {
        return (
            <Alert
                ref={failureRef}
                variant="err"
                tabIndex={-1}
                className="border-err-line [&>svg]:size-4"
            >
                <AlertTitle>{t('connectWorker.token.failed.title')}</AlertTitle>
                <AlertDescription className="flex flex-col items-start gap-2.5 text-body text-err-text">
                    {t('connectWorker.token.failed.text')}
                    <Button
                        type="button"
                        variant="outline"
                        loading={token.creating || token.replacing}
                        loadingLabel=""
                        onClick={() => void issueAgain()}
                    >
                        {t('connectWorker.token.failed.retry')}
                    </Button>
                </AlertDescription>
            </Alert>
        );
    }

    if (hasWorkers === true && !token.creating) {
        return (
            <div className="flex flex-col items-start gap-3 rounded-box border border-line bg-surface p-4">
                <div className="flex flex-col gap-1">
                    <p className="flex items-center gap-2 font-medium">
                        <KeyRound aria-hidden="true" className="size-4 text-muted-foreground" />
                        {t('connectWorker.token.shownOnce.heading')}
                    </p>
                    <p className="text-muted-foreground">
                        {t('connectWorker.token.shownOnce.text')}
                    </p>
                </div>
                <Button
                    type="button"
                    variant="outline"
                    loading={token.replacing}
                    loadingLabel=""
                    onClick={() => void issueAgain()}
                >
                    {t('connectWorker.token.shownOnce.replace')}
                </Button>
            </div>
        );
    }

    return (
        <p className="flex min-h-[4.5rem] items-center gap-2.5 rounded-box border border-dashed border-line-3 px-4 text-muted-foreground">
            <Spinner className="size-4" />
            {hasWorkers === undefined ? tCommon('pending') : t('connectWorker.token.creating')}
        </p>
    );
}
