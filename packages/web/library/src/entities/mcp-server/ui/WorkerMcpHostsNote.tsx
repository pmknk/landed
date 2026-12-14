import { workerMissingTools, type AgentMcpServer } from '@landed/contracts';
import { Alert, AlertDescription } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import type { AttachableMcpServer } from '../model/attachable';
import { McpStatusChip } from './McpStatusChip';

/**
 * A server from workers in the agent editor or a chat's tools: which worker has which tools (workers may have
 * different versions of it), a warning for each worker where it is not connected (runs there
 * won't have its tools) and for each worker that lacks a tool an "only these tools" filter
 * names.
 */
export function WorkerMcpHostsNote({
    attached,
    worker,
    name,
}: {
    readonly attached: AgentMcpServer;
    readonly worker: NonNullable<AttachableMcpServer['worker']>;
    readonly name: string;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const notConnected = worker.hosts.filter(
        ({ status }) => status === 'failed' || status === 'needsSignIn',
    );
    const missing = workerMissingTools(attached, worker.hosts);
    return (
        <div className="flex flex-col gap-2">
            {worker.hosts.length > 0 && (
                <ul
                    aria-label={t('agentMcp.byWorker', { name })}
                    className="flex flex-col gap-1 text-small"
                >
                    {worker.hosts.map((host) => (
                        <li
                            key={`${host.workerId}-${host.scope}`}
                            className="flex flex-wrap items-center gap-x-2 gap-y-1"
                        >
                            <span className="font-semibold">{host.workerName}</span>
                            <McpStatusChip
                                size="xs"
                                status={
                                    host.checking && host.status === 'unchecked'
                                        ? 'checking'
                                        : host.status
                                }
                                toolCount={host.toolCount}
                                reason={host.statusReason}
                            />
                            {host.tools !== null && host.tools.length > 0 && (
                                <span className="font-mono text-mono-sm text-muted-foreground [overflow-wrap:anywhere]">
                                    {host.tools.map((tool) => tool.name).join(', ')}
                                </span>
                            )}
                        </li>
                    ))}
                </ul>
            )}
            {notConnected.map((host) => (
                <Alert key={`nc-${host.workerId}-${host.scope}`} variant="warn">
                    <AlertDescription>
                        {t(
                            host.status === 'needsSignIn'
                                ? 'agentMcp.notConnectedSignIn'
                                : 'agentMcp.notConnectedFailed',
                            {
                                name,
                                worker: host.workerName,
                                reason: host.statusReason ?? '',
                            },
                        )}
                    </AlertDescription>
                </Alert>
            ))}
            {missing.map((one) => (
                <Alert key={`missing-${one.workerName}`} variant="warn">
                    <AlertDescription>
                        {t('agentMcp.missingOnWorker', {
                            count: one.missing.length,
                            names: one.missing.join(', '),
                            worker: one.workerName,
                        })}
                    </AlertDescription>
                </Alert>
            ))}
        </div>
    );
}
