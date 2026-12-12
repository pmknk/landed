import type { AgentNode } from '@landed/contracts';
import { Switch } from '@landed/design-system';
import { NotebookPen } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';

export interface AgentUpdateTicketSectionProps {
    readonly node: AgentNode;
    readonly readOnly: boolean;
    readonly onChange: (update: (agent: AgentNode) => AgentNode) => void;
}

/**
 * An agent block's "May update the ticket" (off by default): its agent gets the Landed tool
 * `update_ticket`, which writes sections of the ticket's Agent notes and sets its labels, type,
 * priority and title. Every change shows in the ticket's history with the agent and block.
 */
export function AgentUpdateTicketSection({
    node,
    readOnly,
    onChange,
}: AgentUpdateTicketSectionProps) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const headingId = useId();
    const switchId = useId();
    const noteId = useId();
    return (
        <section
            aria-labelledby={headingId}
            className="flex flex-col gap-2.5 rounded-box border border-indicator/60 px-3 py-3"
        >
            <h3 id={headingId} className="flex items-center gap-1.5 font-semibold">
                <NotebookPen aria-hidden="true" className="size-3.5 text-link" />
                {t('updateTicket.heading')}
            </h3>
            <div className="flex items-start justify-between gap-3">
                <span className="flex flex-col gap-0.5">
                    <label htmlFor={switchId} className="font-medium">
                        {t('updateTicket.mayUpdate')}
                    </label>
                    <span id={noteId} className="text-small text-muted-foreground">
                        {t('updateTicket.text')}
                    </span>
                </span>
                <Switch
                    id={switchId}
                    checked={node.mayUpdateTicket}
                    disabled={readOnly}
                    aria-describedby={noteId}
                    onChange={(event) =>
                        onChange((one) => ({ ...one, mayUpdateTicket: event.target.checked }))
                    }
                />
            </div>
        </section>
    );
}
