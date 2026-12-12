import { InboxItemType, QuestionSource, type InboxAgentUpdate } from '@landed/contracts';
import { InboxItemNotFound } from '../../domain/run.errors';
import type { InboxRepository } from '../../domain/ports/inbox.repository';
import type { People } from '../../domain/ports/people';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import { memberOf } from '../access/run-access';
import { agentUpdateOf } from '../engine/agent-update';
import { inboxItemOf } from './inbox-lookup';

/**
 * Any member: whether answering this open agent question resumes the agent with a newer
 * version of it (it was saved in the library since its job was built, and the ticket does not
 * pin agent versions), with the agent's name and both versions; null otherwise.
 */
export class GetInboxAgentUpdate {
    constructor(
        private readonly deps: {
            transaction: RunTransaction;
            inbox: InboxRepository;
            people: People;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        itemId: string;
    }): Promise<InboxAgentUpdate> {
        await memberOf(this.deps.people, input, () => new InboxItemNotFound());
        const item = await inboxItemOf(this.deps.inbox, input);
        if (
            item.type !== InboxItemType.enum.question ||
            item.content.source !== QuestionSource.enum.agent ||
            item.state !== 'open' ||
            item.jobId === null
        ) {
            return { update: null };
        }
        const jobId = item.jobId;
        return this.deps.transaction.runLocked(`ticket:${item.ticketId}`, async (scope) => {
            const [ticket, job] = await Promise.all([
                scope.tickets.get(input.workspaceId, item.ticketId),
                scope.jobs.get(jobId),
            ]);
            if (ticket === null || job === null || job.over) return { update: null };
            const updated = await agentUpdateOf(scope, ticket, job);
            return {
                update:
                    updated === null
                        ? null
                        : {
                              agentName: updated.agentName,
                              fromVersion: updated.update.fromVersion,
                              toVersion: updated.update.toVersion,
                          },
            };
        });
    }
}
