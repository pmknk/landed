import type { NodeRunRecord, TicketDetail } from '@landed/contracts';
import type { TFunction } from 'i18next';

/** A step's name as the message says it: its block's title, `#2` for its second try. */
export const stepNameOf = (run: Pick<NodeRunRecord, 'title' | 'attempt'>): string =>
    run.attempt > 1 ? `${run.title} #${run.attempt}` : run.title;

/**
 * The question "Analyze with AI" sends: about a step (why it failed, got stuck or needed
 * several tries), else about the ticket (why it stuck or stopped, or its run as a whole).
 */
export function analyzeMessageOf(
    t: TFunction,
    ticket: TicketDetail,
    run: NodeRunRecord | null,
): string {
    const key = ticket.key;
    if (run !== null) {
        const step = stepNameOf(run);
        if (run.status === 'failed') return t('analyze.stepFailed', { step, key });
        if (run.status === 'stuck') return t('analyze.stepStuck', { step, key });
        if (run.attempt > 1) return t('analyze.stepLooped', { step, key, count: run.attempt });
        return t('analyze.step', { step, key });
    }
    const at = ticket.reason?.nodeTitle ?? null;
    if (ticket.status === 'stuck') {
        return at === null
            ? t('analyze.ticketStuckNoStep', { key })
            : t('analyze.ticketStuck', { key, step: at });
    }
    if (ticket.status === 'stopped' && at !== null) {
        return t('analyze.ticketStopped', { key, step: at });
    }
    return t('analyze.run', { key });
}
