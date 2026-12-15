import type { NodeRunRecord, TicketDetail, TicketNode } from '@landed/contracts';

/** The agent a run of an agent block ran with, as the ticket page shows it. */
export interface RunAgent {
    readonly name: string;
    /** The version its job was built with; null when not known. */
    readonly version: number | null;
    /**
     * The version of the run's first use of that agent, when the agent was updated during the
     * run (it differs from `version`); null otherwise.
     */
    readonly updatedFrom: number | null;
    /** Which commands it might run. */
    readonly commandsMode: TicketNode['agentCommandsMode'];
    /** The agent was deleted from the library, so the step used the copy from the start. */
    readonly removed: boolean;
    /** A Conductor draft agent: it lives only in this ticket. */
    readonly draft: boolean;
}

/**
 * The agent of a block's run: the version its job was built with (each step takes the
 * library's agent as it is then, unless the ticket pins agent versions); for runs from before
 * Landed kept it, the version the run started with.
 */
export function runAgentOf(
    ticket: Pick<TicketDetail, 'runs'>,
    run: Pick<NodeRunRecord, 'agentId' | 'agentVersion' | 'agentCommandsMode' | 'agentSource'>,
    node: TicketNode | undefined,
): RunAgent | null {
    const name = node?.agentName ?? null;
    if (name === null) return null;
    const version = run.agentVersion ?? node?.agentVersion ?? null;
    const first =
        run.agentId === null
            ? null
            : (ticket.runs.find(
                  (other) => other.agentId === run.agentId && other.agentVersion !== null,
              )?.agentVersion ?? null);
    return {
        name,
        version,
        updatedFrom: first !== null && version !== null && first !== version ? first : null,
        commandsMode: run.agentCommandsMode ?? node?.agentCommandsMode ?? null,
        removed: run.agentSource === 'removed',
        draft: run.agentSource === 'draft',
    };
}
