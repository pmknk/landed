import type { NodeRunRecord, TicketDetail } from '@landed/contracts';
import { Button } from '@landed/design-system';
import { requestAskAi } from '@landed/web-shell';
import { Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { analyzeMessageOf, stepNameOf } from '../model/analyze-message';

export interface AnalyzeWithAiButtonProps {
    readonly ticket: TicketDetail;
    /** The step to ask about; the ticket's run as a whole when left out. */
    readonly run?: NodeRunRecord | null;
    readonly size?: 'sm' | 'md';
    readonly variant?: 'secondary' | 'ghost';
    /** Names the step in the button ("Analyze Review code with AI"), for a list of steps. */
    readonly namedStep?: boolean;
}

/**
 * "Analyze with AI": opens the Ask AI panel with the ticket (and the step) as its context and
 * sends a question about why it failed and how to fix it at once. Ask AI only reads and
 * suggests; the person applies what it suggests.
 */
export function AnalyzeWithAiButton({
    ticket,
    run = null,
    size = 'sm',
    variant = 'secondary',
    namedStep = false,
}: AnalyzeWithAiButtonProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const label =
        namedStep && run !== null
            ? t('analyze.buttonStep', { step: stepNameOf(run) })
            : t('analyze.button');
    return (
        <Button
            type="button"
            size={size}
            variant={variant}
            onClick={() =>
                requestAskAi({
                    context: {
                        kind: 'ticket',
                        id: ticket.id,
                        title: `${ticket.key} ${ticket.title}`,
                        ...(run === null
                            ? {}
                            : { step: { runId: run.id, title: stepNameOf(run) } }),
                    },
                    text: analyzeMessageOf(t, ticket, run),
                })
            }
        >
            <Sparkles aria-hidden="true" />
            {label}
        </Button>
    );
}
