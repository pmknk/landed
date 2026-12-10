// The tickets package's messages: a project's tickets, the New ticket dialog, the ticket page
// and the Inbox.
import type { MessageBundle } from '@landed/web-shell';
import en from './locales/en/tickets.json';

export const TICKETS_NAMESPACE = 'tickets';

export const ticketsMessages: MessageBundle = {
    namespace: TICKETS_NAMESPACE,
    messages: { en },
};
