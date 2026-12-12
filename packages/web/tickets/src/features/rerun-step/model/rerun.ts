import { canRerun, type NodeRunView, type TicketDetail } from '@landed/contracts';

/** "Restart step" or "Run from this step". */
export type RerunKind = 'restart' | 'runFrom';

/** Whether a person may run the block again now (the engine's `canRerun`). */
export function canRerunStep(ticket: TicketDetail, nodeId: string): boolean {
    return canRerun(ticket, ticket.nodes, nodeId);
}

/** The block's latest run that a jump did not leave behind. */
export function latestRunOf(ticket: TicketDetail, nodeId: string): NodeRunView | undefined {
    return ticket.runs.filter((run) => run.nodeId === nodeId && !run.superseded).at(-1);
}

/**
 * The run "Restart step" restarts: the run of the block the ticket is at, while it runs, waits,
 * is stuck or was stopped; null when there is none (done, or stuck on its max spend before the
 * block ran — the Inbox decides that one).
 */
export function restartableRun(ticket: TicketDetail): NodeRunView | null {
    const nodeId = ticket.currentNodeId;
    if (nodeId === null || ticket.status === 'done' || ticket.status === 'draft') return null;
    if (ticket.reason?.code === 'ticketBudget') return null;
    if (!canRerunStep(ticket, nodeId)) return null;
    return latestRunOf(ticket, nodeId) ?? null;
}

/**
 * What a step's ⋯ menu and panel offer for a run: "Restart step" for the run the ticket is at,
 * "Run from this step" for the latest run of an earlier block; null for anything else (a run
 * left behind, an older try, Start and Done).
 */
export function rerunOf(ticket: TicketDetail, run: NodeRunView): RerunKind | null {
    if (run.superseded) return null;
    const restartable = restartableRun(ticket);
    if (restartable !== null && restartable.id === run.id) return 'restart';
    if (run.nodeId === ticket.currentNodeId) return null;
    if (latestRunOf(ticket, run.nodeId)?.id !== run.id) return null;
    return canRerunStep(ticket, run.nodeId) ? 'runFrom' : null;
}

/** The session an agent would continue: the block's latest run's (a running job's included). */
export function sessionOf(ticket: TicketDetail, nodeId: string): string | null {
    return latestRunOf(ticket, nodeId)?.sessionId ?? null;
}
