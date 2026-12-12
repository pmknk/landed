import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { MemoryUse, TicketDetail } from '@landed/contracts';
import {
    MemoryDraftCard,
    MemoryIcon,
    MemoryPicker,
    MemoryStatusBadge,
    memoryQueries,
    useMemoryMutations,
    useMemoryScopes,
} from '@landed/web-library';
import { useAnnounce, useApiClient } from '@landed/web-shell';
import { Bot, Eye, Pin, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';

export interface TicketMemoryProps {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
}

/** One line of "Read": a memory and how the ticket's runs had it. */
interface ReadRow {
    readonly key: string;
    readonly memoryId: string;
    readonly name: string;
    readonly icon: LucideIcon;
    readonly text: string;
    readonly pinned: boolean;
}

/**
 * The ticket's "Memory": the memories it pinned and the ones its agents read ("Read"), each
 * with how and Open; the memories its agents saved ("Saved"), drafts with Approve, Edit and
 * Discard for an Owner or an Admin (Open for a Member); and "Pin memory" (any member).
 */
export function TicketMemory({ workspaceId, ticket }: TicketMemoryProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const headingId = useId();
    const memory = useQuery(memoryQueries.ticket(api, workspaceId, ticket.id));
    const scopes = useMemoryScopes(workspaceId);
    const { pin } = useMemoryMutations(workspaceId);
    const data = memory.data;
    if (!data) return null;
    const pinnedIds = data.pinned.map(({ id }) => id);
    const setPins = (memoryIds: string[]) =>
        pin.mutate(
            { ticketId: ticket.id, memoryIds },
            { onError: () => announce(t('memory.pinFailed'), { snackbar: 'err' }) },
        );
    const rows: ReadRow[] = [
        ...data.pinned.map(
            (one): ReadRow => ({
                key: `pin:${one.id}`,
                memoryId: one.id,
                name: one.name,
                icon: Pin,
                text: t('memory.pinned'),
                pinned: true,
            }),
        ),
        ...dedupe(data.read.filter((use) => use.how !== 'pinned')).map(
            (use): ReadRow => ({
                key: `${use.how}:${use.memoryId}:${use.agentName ?? ''}`,
                memoryId: use.memoryId,
                name: use.memoryName,
                icon: use.how === 'opened' ? Eye : Bot,
                text: readText(use, t),
                pinned: false,
            }),
        ),
    ];
    const readCount = new Set(rows.map(({ memoryId }) => memoryId)).size;

    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id={headingId} className="flex items-baseline gap-2 text-h3">
                    {t('memory.heading')}
                    <span className="text-small font-normal text-muted-foreground">
                        {t('memory.counts', { read: readCount, saved: data.saved.length })}
                    </span>
                </h2>
                <MemoryPicker
                    workspaceId={workspaceId}
                    value={pinnedIds}
                    onChange={setPins}
                    label={t('memory.pinnedLabel')}
                    addLabel={t('memory.pin')}
                    hideChips
                    plainButton
                    scopes={[
                        { kind: 'project', projectId: ticket.projectId },
                        ...ticket.repos.map((key) => ({
                            kind: 'repository' as const,
                            repositoryKey: key,
                        })),
                    ]}
                />
            </div>
            <div className="overflow-hidden rounded-card border border-line bg-background">
                <h3 className="border-b border-line bg-surface px-3.5 py-2 text-small font-medium text-text-2">
                    {t('memory.read')}
                </h3>
                {rows.length > 0 ? (
                    <ul>
                        {rows.map((row) => (
                            <li
                                key={row.key}
                                className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-3.5 py-2.5 last:border-b-0"
                            >
                                <span className="min-w-44 font-mono text-mono-sm font-semibold">
                                    {row.name}
                                </span>
                                <span className="flex min-w-0 flex-1 items-center gap-1.5 text-small text-muted-foreground">
                                    <row.icon aria-hidden="true" className="size-3.5 flex-none" />
                                    {row.text}
                                </span>
                                <Link
                                    to="/memory/$memoryId"
                                    params={{ memoryId: row.memoryId }}
                                    className="text-small text-link underline underline-offset-3"
                                    aria-label={t('memory.openName', { name: row.name })}
                                >
                                    {t('memory.open')}
                                </Link>
                                {row.pinned && (
                                    <button
                                        type="button"
                                        aria-label={t('memory.unpin', { name: row.name })}
                                        className="inline-flex size-6 items-center justify-center rounded-[4px] text-muted-foreground hover:bg-muted-bg focus-visible:shadow-focus-control focus-visible:outline-2 focus-visible:outline-transparent"
                                        onClick={() =>
                                            setPins(pinnedIds.filter((id) => id !== row.memoryId))
                                        }
                                    >
                                        <X aria-hidden="true" className="size-3.5" />
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="px-3.5 py-3 text-small text-muted-foreground">
                        {t('memory.noneRead')}
                    </p>
                )}
                {data.saved.length > 0 && (
                    <>
                        <h3 className="border-y border-line bg-surface px-3.5 py-2 text-small font-medium text-text-2">
                            {t('memory.saved')}
                        </h3>
                        <ul>
                            {data.saved.map((saved) => (
                                <li
                                    key={saved.id}
                                    className="border-b border-line px-3.5 py-3 last:border-b-0"
                                >
                                    {saved.status === 'draft' ? (
                                        <MemoryDraftCard
                                            workspaceId={workspaceId}
                                            memory={saved}
                                            showTicket={false}
                                            scopeLabel={scopes.labelOf(saved.scope)}
                                            actions="below"
                                        />
                                    ) : (
                                        <span className="flex flex-wrap items-center gap-2">
                                            <MemoryIcon />
                                            <Link
                                                to="/memory/$memoryId"
                                                params={{ memoryId: saved.id }}
                                                className="font-mono text-mono-sm font-semibold text-foreground"
                                            >
                                                {saved.name}
                                            </Link>
                                            <MemoryStatusBadge status={saved.status} />
                                            <span className="text-small text-muted-foreground">
                                                {saved.description}
                                            </span>
                                        </span>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </>
                )}
            </div>
        </section>
    );
}

/** One use per memory, way and agent: the newest. */
function dedupe(uses: readonly MemoryUse[]): MemoryUse[] {
    const seen = new Set<string>();
    return uses.filter((use) => {
        const key = `${use.memoryId}:${use.how}:${use.agentName ?? ''}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

function readText(use: MemoryUse, t: TFunction): string {
    const agent = use.nodeTitle ?? use.agentName ?? '';
    return use.how === 'opened'
        ? use.run !== null
            ? t('memory.openedIn', { agent, run: use.run })
            : t('memory.opened', { agent })
        : t('memory.alwaysReads', { agent: use.agentName ?? agent });
}
