import {
    canRerun,
    RerunMode,
    type NodeRunRecord,
    type RunLogEntry,
    type TicketDetail,
} from '@landed/contracts';
import { StepCannotRun, TicketNotFound } from '../../domain/run.errors';
import type { People } from '../../domain/ports/people';
import type { Projects } from '../../domain/ports/projects';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import type { RunLogRepository } from '../../domain/ports/run-log.repository';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import { memberOf } from '../access/run-access';
import { advance, type EngineDeps } from '../engine/carry-out';
import { resolveOpenItems } from './act-on-ticket.use-case';
import { ticketByNumber } from './ticket-lookup';
import { detailOf } from './ticket-view';

/** The longest note line of a run log. */
const MAX_NOTE_TEXT = 4_000;

/** A run log line Landed writes into a job's log (who restarted it, and how). */
interface LandedNote {
    readonly run: NodeRunRecord;
    readonly jobId: string;
    readonly text: string;
}

/**
 * "Restart step" (`nodeId` null: the block the ticket is at) and "Run from this step" (an
 * earlier block of the run), for anyone who may stop the ticket (any member of the project).
 * What runs now is stopped: its job is cancelled (the worker ends the process; partial usage
 * is kept as for a stop), its open Inbox items are resolved as `restart`. The block starts a
 * new try (see the engine's `rerun` event); an agent resumes its session when `mode` is
 * `resume` and it has one. A block that cannot run again now answers `StepCannotRun` (409).
 * Who did it goes into the stopped job's and the new job's run log.
 */
export class RerunStep {
    constructor(
        private readonly deps: EngineDeps & {
            transaction: RunTransaction;
            tickets: TicketRepository;
            projects: Projects;
            people: People;
            runLogs: RunLogRepository;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        projectId: string;
        number: string;
        /** The block to run again; null for the block the ticket is at. */
        nodeId: string | null;
        mode: RerunMode;
        note: string;
    }): Promise<TicketDetail> {
        await this.deps.projects.get(input.userId, input.workspaceId, input.projectId);
        const member = await memberOf(this.deps.people, input, () => new TicketNotFound());
        const found = await ticketByNumber(this.deps.tickets, input);
        const note = input.note.trim();
        const { detail, notes } = await this.deps.transaction.runLocked(
            `ticket:${found.id}`,
            async (scope) => {
                const ticket = await ticketByNumber(scope.tickets, input);
                const nodeId = input.nodeId ?? ticket.run.currentNodeId;
                if (
                    ticket.kind === 'child' ||
                    nodeId === null ||
                    !canRerun(ticket.run, ticket.runGraph.nodes, nodeId)
                ) {
                    throw new StepCannotRun();
                }
                const now = this.deps.clock.now();
                const restart = nodeId === ticket.run.currentNodeId;
                const current = ticket.run.runs
                    .filter((run) => run.nodeId === ticket.run.currentNodeId)
                    .at(-1);
                const currentJob =
                    current?.jobId == null ? null : await scope.jobs.get(current.jobId);
                await resolveOpenItems(
                    scope,
                    ticket,
                    member,
                    { action: 'restart', output: null, data: null, text: note || null },
                    now,
                    null,
                );
                const { ignored } = await advance(
                    scope,
                    ticket,
                    {
                        type: 'rerun',
                        nodeId,
                        by: member.name,
                        fresh: input.mode === RerunMode.enum.fresh,
                        note: note || null,
                        sessionId: currentJob?.sessionId ?? null,
                    },
                    this.deps,
                );
                if (ignored) throw new StepCannotRun();
                const runs = ticket.run.runs;
                const stopped = current === undefined ? undefined : ticket.runOf(current.id);
                const started = runs.filter((run) => run.rerun !== null).at(-1);
                const title = started?.title ?? nodeId;
                const notes: LandedNote[] = [];
                if (stopped?.stoppedBy != null && stopped.jobId !== null) {
                    notes.push({
                        run: stopped,
                        jobId: stopped.jobId,
                        text: restart
                            ? `Restarted by ${member.name}`
                            : `Stopped: ${member.name} ran the ticket again from "${title}"`,
                    });
                }
                if (started?.rerun != null && started.jobId !== null) {
                    const how =
                        started.kind === 'agent'
                            ? started.rerun.fresh
                                ? ' — new session'
                                : " — continues the agent's session"
                            : '';
                    notes.push({
                        run: started,
                        jobId: started.jobId,
                        text: `${restart ? `Restarted by ${member.name}` : `Ran again from "${title}" by ${member.name}`}${how}${note ? `. Note: ${note}` : ''}`,
                    });
                }
                return {
                    detail: detailOf(
                        ticket,
                        await scope.jobs.listByTicket(ticket.id),
                        await scope.inbox.listOpenByTicket(ticket.id),
                    ),
                    notes,
                };
            },
        );
        const at = this.deps.clock.now().toISOString();
        for (const one of notes) {
            const entry: RunLogEntry = {
                kind: 'note',
                at,
                level: 'info',
                text: one.text.slice(0, MAX_NOTE_TEXT),
            };
            await this.deps.runLogs.append(
                {
                    jobId: one.jobId,
                    workspaceId: input.workspaceId,
                    ticketId: found.id,
                    runId: one.run.id,
                },
                { entries: [entry] },
                this.deps.clock.now(),
            );
        }
        return detail;
    }
}
