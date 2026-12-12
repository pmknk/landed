import type { ClaudeAuthMode, ClaudeModelUsage, UsageKind, UsagePricing } from '@landed/contracts';

/**
 * What one job that ran `claude` used, as kept for the Usage page: what it was for (kind,
 * project, ticket, step, agent, worker, person) and what the worker reported. Tokens are null
 * when the job reported none (records from before tokens were kept): unknown, not zero. A
 * `partial` record was made from the job's last progress because its end was never reported.
 */
export interface UsageRecord {
    readonly id: string;
    readonly workspaceId: string;
    readonly jobId: string;
    readonly kind: UsageKind;
    readonly projectId: string | null;
    readonly ticketId: string | null;
    readonly step: string | null;
    readonly agentName: string | null;
    readonly workerId: string | null;
    readonly personId: string | null;
    readonly personName: string | null;
    readonly model: string | null;
    readonly inputTokens: number | null;
    readonly outputTokens: number | null;
    readonly cacheWriteTokens: number | null;
    readonly cacheReadTokens: number | null;
    readonly models: readonly ClaudeModelUsage[];
    readonly costUsd: number | null;
    readonly claudeCodeCostUsd: number | null;
    readonly priced: UsagePricing | null;
    readonly partial: boolean;
    readonly authMode: ClaudeAuthMode | null;
    readonly turns: number | null;
    readonly startedAt: Date;
    readonly finishedAt: Date;
}

/** All four token counts of a record, or null when they are unknown. */
export function tokensOf(record: {
    readonly inputTokens: number | null;
    readonly outputTokens: number | null;
    readonly cacheWriteTokens: number | null;
    readonly cacheReadTokens: number | null;
}): number | null {
    if (
        record.inputTokens === null ||
        record.outputTokens === null ||
        record.cacheWriteTokens === null ||
        record.cacheReadTokens === null
    ) {
        return null;
    }
    return (
        record.inputTokens + record.outputTokens + record.cacheWriteTokens + record.cacheReadTokens
    );
}
