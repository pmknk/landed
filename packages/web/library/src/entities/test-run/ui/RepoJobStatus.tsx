import { Alert, AlertDescription, Spinner } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import type { RepoJobState } from '../model/useRepoJob';

/** A repository job at work (with the worker's status line), or why it did not work. */
export function RepoJobStatus({
    state,
    workingLabel,
}: {
    readonly state: RepoJobState;
    readonly workingLabel: string;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    if (state.kind === 'running') {
        return (
            <p role="status" className="flex items-center gap-2 text-text-2">
                <Spinner className="size-4 text-info-text" />
                <span>{state.statusLine ?? workingLabel}</span>
            </p>
        );
    }
    if (state.kind === 'failed' || state.kind === 'startFailed') {
        return (
            <Alert variant="err" role="alert">
                <AlertDescription className="[overflow-wrap:anywhere] whitespace-pre-wrap">
                    {state.kind === 'failed'
                        ? (state.error ?? t('repoImport.failed'))
                        : t(`repoImport.start.${state.reason}`)}
                </AlertDescription>
            </Alert>
        );
    }
    return null;
}
