// @landed/web-tickets: what the app's routes may import from the tickets package — the ticket
// page, the Inbox page, a project's Tickets, the step logs Conductor shows (ADR 0017), the
// ticket and Inbox entities, and the package's messages.
export { InboxPage, type InboxPageProps } from './pages/inbox';
export {
    TicketPage,
    type TicketMapSlot,
    type TicketPageProps,
    type TicketTestsSlot,
} from './pages/ticket';
export { ProjectTickets, type ProjectTicketsProps } from './widgets/project-tickets';
export {
    StepLogFull,
    StepLogTail,
    StepLogsScope,
    type StepLogsScopeProps,
} from './widgets/ticket-run';
export {
    NewTicketDialog,
    type NewTicketDialogProps,
    type TicketPrefill,
} from './features/create-ticket';
export { inboxQueries, useInboxBadge, useOpenInboxCount } from './entities/inbox';
export {
    TicketStatusBadge,
    ticketQueries,
    useRunningTickets,
    type TicketStatusBadgeProps,
} from './entities/ticket';
export { TICKETS_NAMESPACE, ticketsMessages } from './shared/i18n/tickets-messages';
