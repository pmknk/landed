import type { NodeRunView, TicketDetail } from '@landed/contracts';
import { Button } from '@landed/design-system';
import { SaveMemoryDialog, useCanEditMemories } from '@landed/web-library';
import { Brain } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { dataText } from '../../../shared/lib/data-text';

/**
 * "Save as memory" on an agent's run: a dialog prefilled from its output — the block's title
 * and the ticket as the heading, each field as a line — scoped to the ticket's project. Only
 * for an Owner or an Admin, who may add memories.
 */
export function SaveRunAsMemory({
    workspaceId,
    ticket,
    run,
}: {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    readonly run: NodeRunView;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const canEdit = useCanEditMemories();
    const [open, setOpen] = useState(false);
    if (!canEdit) return null;
    const fields = Object.entries(run.data ?? {}).map(
        ([field, value]) => [field, dataText(value)] as const,
    );
    const first = fields[0]?.[1] ?? '';
    return (
        <>
            <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>
                <Brain aria-hidden="true" className="size-3.5!" />
                {t('memory.saveAs')}
            </Button>
            <SaveMemoryDialog
                workspaceId={workspaceId}
                open={open}
                onOpenChange={setOpen}
                initial={{
                    name: ticket.title,
                    description: first.split('\n')[0] ?? '',
                    body: [
                        `## ${ticket.title}`,
                        '',
                        ...fields.map(([field, value]) => `- **${field}:** ${value}`),
                        '',
                        `From ${ticket.key} (${run.title}).`,
                        '',
                    ].join('\n'),
                    scope: { kind: 'project', projectId: ticket.projectId },
                }}
            />
        </>
    );
}
