import { Link } from '@tanstack/react-router';
import type { Memory } from '@landed/contracts';
import { Badge, Button } from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { Bot, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditMemories } from '../model/useCanEditMemories';
import { useMemoryMutations } from '../api/memory.mutations';
import { ticketNumberOf } from '../lib/relative-time';
import { MemoryCompareDialog } from './MemoryCompareDialog';
import { MemoryIcon } from './MemoryIcon';

/** How many lines of a draft's text the card shows. */
const SHOWN_LINES = 3;

export interface MemoryDraftCardProps {
    readonly workspaceId: string;
    readonly memory: Memory;
    /** Where it was saved: "from WEB-2 · Developer" (Inbox) or "Developer · run 2" (ticket). */
    readonly showTicket?: boolean;
    /** The scope's label, after the source ("Project · web-app"). */
    readonly scopeLabel?: string;
    /** Approve, Edit and Discard beside the text (Inbox) or below it (ticket). */
    readonly actions?: 'side' | 'below';
}

/**
 * A memory an agent saved that waits for approval: its name, Draft, where it came from, its
 * description and first lines, "May contradict <name>" with Compare, then Approve, Edit
 * (its editor) and Discard (deletes it) for an Owner or an Admin; a Member gets only Open (its
 * editor, read only).
 */
export function MemoryDraftCard({
    workspaceId,
    memory,
    showTicket = true,
    scopeLabel,
    actions = 'side',
}: MemoryDraftCardProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const canEdit = useCanEditMemories();
    const { setStatus, remove } = useMemoryMutations(workspaceId);
    const [comparing, setComparing] = useState(false);
    const { source } = memory;
    const lines = memory.body.trim().split('\n');
    const head = lines.slice(0, SHOWN_LINES).join('\n') + (lines.length > SHOWN_LINES ? '\n…' : '');
    const agent = source.nodeTitle ?? source.agentName;
    const open = (
        <Button asChild size="sm" variant="secondary">
            <Link to="/memory/$memoryId" params={{ memoryId: memory.id }}>
                {t('memoryDraft.open')}
            </Link>
        </Button>
    );
    const buttons = !canEdit ? (
        <div className="flex flex-wrap items-center gap-2">{open}</div>
    ) : (
        <div className="flex flex-wrap items-center gap-2">
            <Button
                type="button"
                size="sm"
                loading={setStatus.isPending}
                loadingLabel={t('memory.approving')}
                onClick={() =>
                    setStatus.mutate(
                        { memory, status: 'approved' },
                        {
                            onSuccess: () =>
                                announce(t('memory.statusSet.approved', { name: memory.name }), {
                                    snackbar: 'ok',
                                }),
                            onError: () => announce(t('failed'), { snackbar: 'err' }),
                        },
                    )
                }
            >
                {t('memory.approve')}
            </Button>
            <Button asChild size="sm" variant="secondary">
                <Link to="/memory/$memoryId" params={{ memoryId: memory.id }}>
                    {t('memoryDraft.edit')}
                </Link>
            </Button>
            <Button
                type="button"
                size="sm"
                variant="ghost"
                loading={remove.isPending}
                loadingLabel={t('memoryDraft.discarding')}
                onClick={() =>
                    remove.mutate(memory.id, {
                        onSuccess: () =>
                            announce(t('memoryDraft.discarded', { name: memory.name }), {
                                snackbar: 'ok',
                            }),
                        onError: () => announce(t('failed'), { snackbar: 'err' }),
                    })
                }
            >
                {t('memoryDraft.discard')}
            </Button>
        </div>
    );
    return (
        <article
            aria-label={memory.name}
            className={`flex gap-3 ${actions === 'side' ? 'flex-wrap lg:flex-nowrap' : ''}`}
        >
            <MemoryIcon />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted-foreground">
                    <span className="font-mono text-mono-sm font-semibold text-foreground">
                        {memory.name}
                    </span>
                    <Badge variant="warn">{t('memory.status.draft')}</Badge>
                    {showTicket && source.ticketKey && source.projectId ? (
                        <span>
                            {t('memoryDraft.from')}{' '}
                            <Link
                                to="/projects/$projectId/tickets/$ticketNumber"
                                params={{
                                    projectId: source.projectId,
                                    ticketNumber: ticketNumberOf(source.ticketKey),
                                }}
                                className="text-link underline underline-offset-3"
                            >
                                {source.ticketKey}
                            </Link>
                            {agent && ` · ${agent}`}
                        </span>
                    ) : (
                        agent && (
                            <span className="inline-flex items-center gap-1">
                                <Bot aria-hidden="true" className="size-3.5" />
                                {[
                                    agent,
                                    source.run !== null
                                        ? t('memory.run', { run: source.run })
                                        : null,
                                    scopeLabel,
                                ]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </span>
                        )
                    )}
                </p>
                <p className="text-small text-text-2">{memory.description}</p>
                {head !== '' && (
                    <pre className="rounded-box border border-line bg-surface px-3 py-2 font-mono text-mono-sm whitespace-pre-wrap text-text-2 [overflow-wrap:anywhere]">
                        {head}
                    </pre>
                )}
                {memory.conflict && (
                    <div className="flex flex-wrap items-center gap-2 rounded-box bg-warn-bg px-3 py-2 text-small text-warn-text">
                        <TriangleAlert aria-hidden="true" className="size-3.5 flex-none" />
                        <span className="min-w-0 flex-1">
                            {t(`memory.mayContradict.${memory.conflict.reason}`, {
                                name: memory.conflict.name,
                            })}
                        </span>
                        <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => setComparing(true)}
                        >
                            {t('memoryDraft.compare')}
                        </Button>
                        <MemoryCompareDialog
                            workspaceId={workspaceId}
                            draft={memory}
                            open={comparing}
                            onOpenChange={setComparing}
                        />
                    </div>
                )}
                {actions === 'below' && buttons}
            </div>
            {actions === 'side' && <div className="flex-none">{buttons}</div>}
        </article>
    );
}
