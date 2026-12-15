import { desktopBridge } from '@landed/web-shell';

/** The Conductor route of a ticket (`/conductor/FCA-12`) or of a new session (`/conductor/new`). */
export const conductorHref = (ticketKey: string | null): string =>
    ticketKey === null ? '/conductor/new' : `/conductor/${encodeURIComponent(ticketKey)}`;

/**
 * Opens Conductor in a Landed Desktop window of its own; false in a browser (or an older Landed
 * Desktop), where the caller goes to the route instead.
 */
export function openConductor(ticketKey: string | null): boolean {
    const bridge = desktopBridge();
    if (bridge?.openConductorWindow === undefined) return false;
    void bridge.openConductorWindow(conductorHref(ticketKey));
    return true;
}
