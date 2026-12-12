// The links Ask AI cites in an answer to a ticket's run log: the Run tab at a step, and at an
// entry (`/projects/<id>/tickets/<n>?tab=run&step=<runId>&entry=<id>`, as the run log tools
// give them). Only this shape is followed, inside the app; any other path is dropped.

const RUN_LINK = /^\/projects\/([0-9a-f-]{36})\/tickets\/([1-9]\d{0,8})(?:\?([^#\s]*))?$/;
const STEP = /^(all|[0-9a-f-]{36})$/;
const ENTRY = /^[1-9]\d{0,15}$/;

/** Where a run link goes; null for any other address. */
export interface RunLink {
    readonly projectId: string;
    readonly ticketNumber: string;
    readonly step: string | null;
    readonly entry: string | null;
}

export function runLinkOf(href: string): RunLink | null {
    const match = RUN_LINK.exec(href.trim());
    if (match === null) return null;
    const query = new URLSearchParams(match[3] ?? '');
    const step = query.get('step');
    const entry = query.get('entry');
    return {
        projectId: match[1] ?? '',
        ticketNumber: match[2] ?? '',
        step: step !== null && STEP.test(step) ? step : null,
        entry: entry !== null && ENTRY.test(entry) ? entry : null,
    };
}
