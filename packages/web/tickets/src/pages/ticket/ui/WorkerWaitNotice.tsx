import type { WorkerWait } from '@landed/contracts';
import { Alert, AlertDescription } from '@landed/design-system';
import { Link } from '@tanstack/react-router';
import { WorkspacePath } from '@landed/web-shell';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';

/**
 * Why the ticket's next job has not started: no online worker has the repositories and
 * secrets it needs ("Waiting for a worker with hortus, tkt"), or the worker it is pinned to is
 * offline or lacks them. Links to Repositories and Workers, where that is fixed.
 */
export function WorkerWaitNotice({ wait }: { readonly wait: WorkerWait }) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const repos = wait.repos.join(', ');
    const secrets = wait.secrets.join(', ');
    const what =
        repos !== '' && secrets !== ''
            ? t('workerWait.reposAndSecrets', { repos, secrets })
            : repos !== ''
              ? t('workerWait.repos', { repos })
              : secrets !== ''
                ? t('workerWait.secrets', { secrets })
                : null;
    const text =
        wait.workerId !== null
            ? what === null
                ? t('workerWait.pinnedOffline', {
                      worker: wait.workerName ?? t('workerWait.removed'),
                  })
                : t('workerWait.pinned', {
                      worker: wait.workerName ?? t('workerWait.removed'),
                      what,
                  })
            : what === null
              ? t('workerWait.any')
              : t('workerWait.someWorker', { what });
    return (
        <Alert variant="warn" data-worker-wait="">
            <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body">
                <span>{text}</span>
                {wait.repos.length > 0 && (
                    <Link to={WorkspacePath.Repositories} className="text-link">
                        {t('workerWait.openRepositories')}
                    </Link>
                )}
                <Link to={WorkspacePath.Workers} className="text-link">
                    {t('workerWait.openWorkers')}
                </Link>
            </AlertDescription>
        </Alert>
    );
}
