import type { TicketReason } from '@landed/contracts';
import type { TFunction } from 'i18next';

/**
 * Why a ticket is stuck or stopped, in one sentence of the `tickets` namespace: "Write code was
 * sent back 3 times; its limit is 2."
 */
export function reasonText(t: TFunction, reason: TicketReason): string {
    const values = {
        node: reason.nodeTitle ?? '',
        target: reason.targetTitle ?? reason.nodeTitle ?? '',
        output: reason.output ?? '',
        count: reason.count ?? 0,
        max: reason.max ?? 0,
        message: reason.message ?? '',
        by: reason.by ?? '',
        spent: `$${(reason.spentUsd ?? 0).toFixed(2)}`,
        budget: `$${(reason.budgetUsd ?? 0).toFixed(2)}`,
        subTicket: reason.subTicket ?? '',
        repo: reason.repo ?? '',
        files:
            reason.files.slice(0, 5).join(', ') +
            (reason.files.length > 5 ? ` (+${reason.files.length - 5})` : ''),
    };
    if (reason.code === 'stoppedByPerson' && reason.by === null) {
        return t('reason.stoppedByNobody');
    }
    const key =
        reason.message === null &&
        (reason.code === 'conditionError' ||
            reason.code === 'jobFailed' ||
            reason.code === 'invalidOutput')
            ? `reason.${reason.code}Bare`
            : `reason.${reason.code}`;
    return t(key, { ...values, ns: 'tickets' });
}
