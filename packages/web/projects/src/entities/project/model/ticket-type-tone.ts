import type { TicketType, TicketTypeColor } from '@landed/contracts';

/** How a ticket type's badge and swatch look in each of its colours. */
export const TICKET_TYPE_TONE: Record<TicketTypeColor, string> = {
    gray: 'border-line-2 bg-muted-bg text-text-2',
    blue: 'border-info-line bg-info-bg text-info-text',
    green: 'border-ok-line bg-ok-bg text-ok-text',
    amber: 'border-warn-line bg-warn-bg text-warn-text',
    red: 'border-err-line bg-err-bg text-err-text',
    violet: 'border-transparent bg-mod-bg text-mod-text',
};

/** A type without a colour. */
export const PLAIN_TICKET_TYPE_TONE = 'border-line bg-background text-text-2';

/** The look of a ticket of type `name` in a project with `types`, without regard to case. */
export function ticketTypeTone(types: readonly TicketType[], name: string): string {
    const color = types.find((type) => type.name.toLowerCase() === name.toLowerCase())?.color;
    return color ? TICKET_TYPE_TONE[color] : PLAIN_TICKET_TYPE_TONE;
}
