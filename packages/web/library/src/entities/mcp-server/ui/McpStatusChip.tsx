import type { McpServerItem, WorkerMcpOverallStatus } from '@landed/contracts';
import { Badge } from '@landed/design-system';
import { CircleCheck, CircleX, Loader, LockKeyhole, CircleDashed } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

/** What a status chip says: a check's outcome, or that none is known. */
export type McpStatusKind = WorkerMcpOverallStatus | 'notTested';

export interface McpStatusChipProps {
    readonly status: McpStatusKind;
    /** `connected`: how many tools it listed. */
    readonly toolCount?: number | null;
    /** `failed`: the short reason, shown after "Failed:". */
    readonly reason?: string | null;
    /** `connected`: whether the tools are only those a real run saw (names, no listing). */
    readonly toolsFromRun?: boolean;
    /** Who said it: Claude Code itself (`claude mcp list` on the worker) or Landed's check. */
    readonly source?: 'claudeCode' | 'landed' | null;
    readonly size?: 'sm' | 'xs';
}

/**
 * A server's connection status as one chip: "✓ Connected · 12 tools", "⚠ Needs browser sign-in",
 * "✗ Failed: command not found", "… Checking", "Not checked yet". The words carry the meaning;
 * the icon and colour only repeat it. A server that is only discovered is never "connected".
 */
export function McpStatusChip({
    status,
    toolCount,
    reason,
    toolsFromRun = false,
    source = null,
    size = 'sm',
}: McpStatusChipProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const small = size === 'xs' ? 'text-[11px]' : undefined;
    const byClaude = source === 'claudeCode';
    switch (status) {
        case 'connected':
            return (
                <Badge
                    variant="ok"
                    className={small}
                    icon={<CircleCheck aria-hidden="true" />}
                    title={byClaude ? t('mcpStatus.byClaudeTitle') : undefined}
                >
                    {toolCount === null || toolCount === undefined
                        ? byClaude
                            ? t('mcpStatus.connectedByClaude')
                            : t('mcpStatus.connected')
                        : t(
                              toolsFromRun
                                  ? 'mcpStatus.connectedRunTools'
                                  : byClaude
                                    ? 'mcpStatus.connectedByClaudeTools'
                                    : 'mcpStatus.connectedTools',
                              { count: toolCount },
                          )}
                </Badge>
            );
        case 'needsSignIn':
            return (
                <Badge
                    variant="warn"
                    className={small}
                    icon={<LockKeyhole aria-hidden="true" />}
                    title={byClaude ? t('mcpStatus.byClaudeTitle') : undefined}
                >
                    {t('mcpStatus.needsSignIn')}
                </Badge>
            );
        case 'failed':
            return (
                <Badge
                    variant="err"
                    className={`max-w-full ${small ?? ''}`}
                    icon={<CircleX aria-hidden="true" />}
                    title={reason ?? undefined}
                >
                    <span className="truncate">
                        {reason === null || reason === undefined || reason === ''
                            ? t('mcpStatus.failed')
                            : t('mcpStatus.failedWhy', { reason: shortReason(reason) })}
                    </span>
                </Badge>
            );
        case 'checking':
            return (
                <Badge
                    variant="info"
                    className={small}
                    icon={<Loader aria-hidden="true" className="motion-safe:animate-spin" />}
                >
                    {t('mcpStatus.checking')}
                </Badge>
            );
        case 'gone':
            return (
                <Badge variant="neutral" className={small}>
                    {t('mcpStatus.gone')}
                </Badge>
            );
        case 'notTested':
            return (
                <Badge
                    variant="neutral"
                    className={small}
                    icon={<CircleDashed aria-hidden="true" />}
                >
                    {t('mcpStatus.notTested')}
                </Badge>
            );
        case 'unchecked':
            return (
                <Badge
                    variant="neutral"
                    className={small}
                    icon={<CircleDashed aria-hidden="true" />}
                >
                    {t('mcpStatus.unchecked')}
                </Badge>
            );
    }
}

/** "Command not found on this worker." → "command not found on this worker". */
function shortReason(reason: string): string {
    const text = reason.replace(/\.$/, '');
    // A name keeps its capital: "Claude Code could not connect…".
    if (/^Claude\b/.test(text)) return text;
    return `${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}

/**
 * A library server's status from its last "Test connection": connected with its tools when the
 * last test listed them, failed (with why) when the last one failed, else not tested.
 */
export function libraryMcpStatusOf(
    server: Pick<McpServerItem, 'tools' | 'toolsCheckedAt' | 'toolsError' | 'toolsErrorAt'>,
): { status: McpStatusKind; toolCount: number | null; reason: string | null } {
    const okAt = server.toolsCheckedAt === null ? 0 : Date.parse(server.toolsCheckedAt);
    const failedAt = server.toolsErrorAt === null ? 0 : Date.parse(server.toolsErrorAt);
    if (server.toolsError !== null && failedAt >= okAt) {
        return { status: 'failed', toolCount: null, reason: server.toolsError };
    }
    if (server.tools !== null) {
        return { status: 'connected', toolCount: server.tools.length, reason: null };
    }
    return { status: 'notTested', toolCount: null, reason: null };
}
