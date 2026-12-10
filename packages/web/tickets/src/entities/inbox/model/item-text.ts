import type { InboxItem } from '@landed/contracts';
import type { TFunction } from 'i18next';

/** The most a question's first line is shown with in a list, in characters. */
const TITLE_LENGTH = 80;

/** An item's kind, as the small coloured word before its context: "Question", "Loop limit". */
export function itemKindText(t: TFunction, item: InboxItem): string {
    if (item.type === 'question') {
        return item.source === 'agent'
            ? t('inbox.kind.question', { ns: 'tickets' })
            : t('inbox.kind.waits', { ns: 'tickets' });
    }
    return t(`inbox.kind.${item.reason?.code ?? 'stuck'}`, { ns: 'tickets' });
}

/**
 * An item's title: an agent's question's first line, or what a person block waits for; why a ticket is
 * stuck, short ("Write code was sent back 3 times").
 */
export function itemTitle(t: TFunction, item: InboxItem): string {
    if (item.type === 'question') {
        if (item.source !== 'agent') {
            return t('inbox.title.waits', { node: item.nodeTitle, ns: 'tickets' });
        }
        const line = (item.question ?? '')
            .split('\n')
            .find((part) => part.trim() !== '')
            ?.trim();
        if (!line) return t('inbox.title.waits', { node: item.nodeTitle, ns: 'tickets' });
        const plain = line.replace(/^#+\s*/, '');
        return plain.length > TITLE_LENGTH ? `${plain.slice(0, TITLE_LENGTH - 1)}…` : plain;
    }
    const reason = item.reason;
    return t(`inbox.title.${reason?.code ?? 'stuck'}`, {
        node: reason?.nodeTitle ?? item.nodeTitle,
        target: reason?.targetTitle ?? item.nodeTitle,
        count: reason?.count ?? 0,
        ns: 'tickets',
    });
}
