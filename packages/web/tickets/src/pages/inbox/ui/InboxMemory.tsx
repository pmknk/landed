import type { Memory } from '@landed/contracts';
import { MemoryDraftCard } from '@landed/web-library';
import { Brain } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';

export interface InboxMemoryProps {
    readonly workspaceId: string;
    /** The workspace's drafts, newest first. */
    readonly drafts: readonly Memory[];
}

/**
 * Inbox's "Memory": every draft an agent saved, with Compare, and Approve, Edit and Discard for
 * an Owner or an Admin (a Member gets Open).
 */
export function InboxMemory({ workspaceId, drafts }: InboxMemoryProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    return (
        <div className="flex flex-col gap-3">
            <p className="text-small text-muted-foreground">{t('inbox.memoryIntro')}</p>
            {drafts.length === 0 ? (
                <div className="flex flex-col items-center gap-3 rounded-panel border border-dashed border-line-3 px-6 py-12 text-center">
                    <Brain aria-hidden="true" className="size-6 text-muted-foreground" />
                    <p className="text-h3">{t('inbox.memoryEmpty')}</p>
                    <p className="max-w-96 text-muted-foreground">{t('inbox.memoryEmptyText')}</p>
                </div>
            ) : (
                <ul className="overflow-hidden rounded-card border border-line bg-background">
                    {drafts.map((memory) => (
                        <li
                            key={memory.id}
                            className="border-b border-line px-4 py-3.5 last:border-b-0"
                        >
                            <MemoryDraftCard workspaceId={workspaceId} memory={memory} />
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
