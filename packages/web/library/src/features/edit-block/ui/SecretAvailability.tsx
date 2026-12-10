import { useQuery } from '@tanstack/react-query';
import { Badge } from '@landed/design-system';
import { useApiClient } from '@landed/web-shell';
import { workerQueries } from '@landed/web-workers';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

export interface SecretAvailabilityProps {
    readonly workspaceId: string;
    readonly name: string;
}

/**
 * Which of the workspace's workers have a secret, from the names each one tells: a green badge
 * and their names when some have it, a warning when none does. Only names are compared; Landed
 * never sees a value.
 */
export function SecretAvailability({ workspaceId, name }: SecretAvailabilityProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const workers = useQuery({ ...workerQueries.list(api, workspaceId), refetchInterval: 30_000 });
    if (workers.data === undefined) return null;
    const holders = workers.data.workers.filter(({ secretNames }) => secretNames.includes(name));
    if (holders.length === 0) {
        return <Badge variant="warn">{t('block.secretOnNoWorker')}</Badge>;
    }
    return (
        <Badge variant="ok" title={holders.map((worker) => worker.name).join(', ')}>
            {t('block.secretOnWorkers', {
                names: holders.map((worker) => worker.name).join(', '),
            })}
        </Badge>
    );
}
