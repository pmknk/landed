import {
    InboxItemType,
    QuestionSource,
    type AnswerInboxItemInput,
    type InboxItem as InboxItemView,
} from '@landed/contracts';
import {
    InboxItemClosed,
    InboxItemNotFound,
    InvalidAnswer,
    TicketNotFound,
} from '../../domain/run.errors';
import type { InboxRepository } from '../../domain/ports/inbox.repository';
import type { People } from '../../domain/ports/people';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import { memberOf } from '../access/run-access';
import { agentUpdateOf } from '../engine/agent-update';
import { advance, type EngineDeps } from '../engine/carry-out';
import { inboxItemOf } from './inbox-lookup';
import { inboxViewOf } from './inbox-view';

/**
 * Any member answers a question of the Inbox. A person block's question takes one of the
 * block's outputs with every field of it filled, and the ticket goes on along that output. An
 * agent's question takes text; the answer goes onto the agent's job, which resumes its session
 * — with the library's newer version of the agent when it was saved again while it waited and
 * the ticket does not pin agent versions (`agentUpdateOf`).
 * A person block's text is the person's comment for the next step: the run hands it on as
 * `note`, and an agent block the answer's wire leads to reads it in its prompt.
 * An answer that does not fit is refused with `InvalidAnswer`; an item that is not open with
 * `InboxItemClosed`. Who answered is kept.
 */
export class AnswerInboxItem {
    constructor(
        private readonly deps: EngineDeps & {
            transaction: RunTransaction;
            inbox: InboxRepository;
            people: People;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        itemId: string;
        answer: AnswerInboxItemInput;
    }): Promise<InboxItemView> {
        const member = await memberOf(this.deps.people, input, () => new InboxItemNotFound());
        const found = await inboxItemOf(this.deps.inbox, input);
        if (found.type !== InboxItemType.enum.question) throw new InvalidAnswer();
        return this.deps.transaction.runLocked(`ticket:${found.ticketId}`, async (scope) => {
            const item = await inboxItemOf(scope.inbox, input);
            item.assertOpen();
            const ticket = await scope.tickets.get(input.workspaceId, item.ticketId);
            if (ticket === null) throw new TicketNotFound();
            const now = this.deps.clock.now();
            const { answer } = input;

            if (item.content.source === QuestionSource.enum.agent) {
                if (answer.text === '' || item.jobId === null) throw new InvalidAnswer();
                const job = await scope.jobs.get(item.jobId);
                if (job === null || job.over) throw new InboxItemClosed();
                item.resolve(
                    member,
                    { action: 'answer', output: null, data: null, text: answer.text },
                    now,
                );
                await scope.inbox.save(item);
                // The agent was saved again while it waited: the answer resumes it with the
                // library's version (unless the ticket pins agent versions).
                const updated = await agentUpdateOf(scope, ticket, job);
                job.deliverAnswer(
                    {
                        questionId: item.id,
                        text: answer.text,
                        answeredBy: member.name,
                        answeredAt: now.toISOString(),
                        agentUpdate: updated?.update ?? null,
                    },
                    now,
                );
                await scope.jobs.save(job);
                if (updated !== null) ticket.noteAgentUpdated(job.runId, updated.used, now);
                const moved = await advance(
                    scope,
                    ticket,
                    { type: 'jobAnswered', runId: job.runId, by: member.name },
                    this.deps,
                );
                if (updated !== null && moved.ignored) await scope.tickets.save(ticket);
                return inboxViewOf(item);
            }

            const output = item.content.outputs.find(({ key }) => key === answer.output);
            if (output === undefined || item.runId === null) throw new InvalidAnswer();
            const data: Record<string, string> = {};
            for (const field of output.fields) {
                const value = (answer.data[field] ?? '').trim();
                if (value === '') throw new InvalidAnswer();
                data[field] = value;
            }
            item.resolve(
                member,
                { action: 'answer', output: output.key, data, text: answer.text || null },
                now,
            );
            await scope.inbox.save(item);
            const { ignored } = await advance(
                scope,
                ticket,
                {
                    type: 'personAnswered',
                    runId: item.runId,
                    output: output.key,
                    data,
                    by: member.name,
                    note: answer.text || null,
                },
                this.deps,
            );
            if (ignored) throw new InboxItemClosed();
            return inboxViewOf(item);
        });
    }
}
