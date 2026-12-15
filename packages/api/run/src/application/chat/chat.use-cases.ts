import type { Clock, IdGenerator } from '@landed/kernel';
import {
    CHAT_SUMMARY_MESSAGE_LENGTH,
    CHAT_SUMMARY_MESSAGES,
    ChatContextKind,
    ChatRole,
    ChatPersonalSettings,
    ChatSettings,
    DEFAULT_CHAT_SETTINGS,
    type ChatSuggestion,
    JobKind,
    MAX_CHAT_MESSAGES,
    SendChatMessageInput,
    type ChatAppliedResult,
    type ChatConversation as ChatConversationView,
    type ChatConversationList,
    type ChatConversationSummary,
    type ChatMessage as ChatMessageView,
    type ChatSettings as ChatSettingsValue,
    type ChatSummaryLine,
    type JobProject,
    type JobRepository as JobRepositorySpec,
    type WorkerJob,
} from '@landed/contracts';
import { z } from 'zod';
import { ChatConversation, ChatKind, ChatMessage } from '../../domain/chat/chat.aggregate';
import { Job } from '../../domain/job/job.aggregate';
import type { ChatRepository } from '../../domain/ports/chat.repository';
import type { People } from '../../domain/ports/people';
import type { Projects } from '../../domain/ports/projects';
import type { Repositories } from '../../domain/ports/repositories';
import type { RunScope, RunTransaction } from '../../domain/ports/run-transaction';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import type { Workers } from '../../domain/ports/workers';
import {
    ChatBusy,
    ChatConversationNotFound,
    ChatNeedsProject,
    ChatTooLong,
    NotAllowedToChangeChatSettings,
    RepositoryNotOnWorker,
    WorkerOffline,
} from '../../domain/run.errors';
import { memberOf } from '../access/run-access';
import { recordPartialUsage } from '../usage/record-usage';

const Id = z.uuid();

/** The branch a chat job names: it works on none (no worktree is made for it). */
const CHAT_BRANCH = 'landed/chat';

type Member = { userId: string; workspaceId: string };

/** What applying or undoing did to one proposal of an answer. */
export type ProposalOutcome =
    | {
          type: 'applied';
          suggestionId: string;
          result: ChatAppliedResult | null;
          /** What Undo needs; null when it cannot put it back. */
          undo: unknown;
          autoApplied: boolean;
      }
    | { type: 'failed'; suggestionId: string; error: string }
    | { type: 'undone'; suggestionId: string };

export function chatSummaryOf(conversation: ChatConversation): ChatConversationSummary {
    return {
        id: conversation.id,
        title: conversation.title,
        workerId: conversation.workerId,
        costUsd: conversation.costUsd,
        createdAt: conversation.createdAt.toISOString(),
        updatedAt: conversation.updatedAt.toISOString(),
    };
}

export function chatMessageViewOf(message: ChatMessage): ChatMessageView {
    return {
        id: message.id,
        role: message.role,
        text: message.text,
        state: message.state,
        statusLine: message.statusLine,
        model: message.model,
        readCode: message.readCode,
        context: message.context,
        suggestions: [...message.suggestions],
        costUsd: message.costUsd,
        turns: message.turns,
        sessionId: message.sessionId,
        newSession: message.newSession,
        error: message.error,
        steps: [...message.steps],
        question: message.question,
        createdAt: message.createdAt.toISOString(),
        finishedAt: message.finishedAt?.toISOString() ?? null,
    };
}

export const chatViewOf = (
    conversation: ChatConversation,
    messages: readonly ChatMessage[],
): ChatConversationView => ({
    ...chatSummaryOf(conversation),
    messages: messages.map(chatMessageViewOf),
});

/** The conversation so far, cut short, for a new session when the last cannot be resumed. */
function summaryOf(messages: readonly ChatMessage[]): ChatSummaryLine[] {
    return messages
        .filter((message) => message.text.trim() !== '')
        .slice(-CHAT_SUMMARY_MESSAGES)
        .map((message) => ({
            role: message.role,
            text:
                message.text.length > CHAT_SUMMARY_MESSAGE_LENGTH
                    ? `${message.text.slice(0, CHAT_SUMMARY_MESSAGE_LENGTH - 1)}…`
                    : message.text,
        }));
}

/**
 * "Ask AI" for any member of the workspace: their own conversations only (another person's is
 * `ChatConversationNotFound`). Each message is one `chat` job on the worker picked, which must
 * be online; the first message of a conversation starts a session, the next ones resume the
 * session of the last answer. Stop cancels the running answer's job. The limits of a message
 * are the workspace's, which only an Owner or an Admin changes.
 */
export class ChatUseCases {
    constructor(
        private readonly deps: {
            transaction: RunTransaction;
            chats: ChatRepository;
            people: People;
            workers: Workers;
            projects: Projects;
            repositories: Repositories;
            tickets: TicketRepository;
            clock: Clock;
            ids: IdGenerator;
        },
    ) {}

    async list(input: Member): Promise<ChatConversationList> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        const conversations = await this.deps.chats.listConversations(
            input.workspaceId,
            input.userId,
        );
        return { conversations: conversations.map(chatSummaryOf) };
    }

    async get(input: Member & { conversationId: string }): Promise<ChatConversationView> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        const conversation = await this.ownConversation(this.deps.chats, input);
        return chatViewOf(conversation, await this.deps.chats.listMessages(conversation.id));
    }

    async send(input: Member & { request: SendChatMessageInput }): Promise<ChatConversationView> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        const request = SendChatMessageInput.parse(input.request);
        const online = await this.deps.workers.isOnline(
            input.userId,
            input.workspaceId,
            request.workerId,
        );
        if (!online) throw new WorkerOffline();
        const project = request.readCode
            ? await this.projectToRead(input, request.context, request.workerId)
            : null;
        const settings =
            (await this.deps.chats.getSettings(input.workspaceId)) ?? DEFAULT_CHAT_SETTINGS;
        const conversationId = request.conversationId ?? this.deps.ids.next();
        return this.deps.transaction.runLocked(`ticket:${conversationId}`, async (scope) => {
            const now = this.deps.clock.now();
            let conversation: ChatConversation;
            let earlier: readonly ChatMessage[] = [];
            if (request.conversationId === null) {
                conversation = ChatConversation.start({
                    id: conversationId,
                    workspaceId: input.workspaceId,
                    userId: input.userId,
                    firstMessage: request.text,
                    workerId: request.workerId,
                    now,
                });
                await scope.chats.addConversation(conversation);
            } else {
                conversation = await this.ownConversation(scope.chats, {
                    ...input,
                    conversationId,
                });
                earlier = await scope.chats.listMessages(conversationId);
                if (earlier.some((message) => !message.over)) throw new ChatBusy();
                if (earlier.length + 2 > MAX_CHAT_MESSAGES) throw new ChatTooLong();
                conversation.touch(request.workerId, now);
                await scope.chats.saveConversation(conversation);
            }
            const resumeSessionId =
                [...earlier]
                    .reverse()
                    .find(
                        (message) =>
                            message.role === ChatRole.enum.assistant && message.sessionId !== null,
                    )?.sessionId ?? null;
            const asked = ChatMessage.fromPerson({
                id: this.deps.ids.next(),
                conversationId,
                text: request.text,
                model: request.model,
                readCode: request.readCode,
                context: request.context,
                now,
            });
            const jobId = this.deps.ids.next();
            const answer = ChatMessage.answer({
                id: this.deps.ids.next(),
                conversationId,
                model: request.model,
                readCode: request.readCode,
                context: request.context,
                jobId,
                now: new Date(now.getTime() + 1),
            });
            const payload: WorkerJob = {
                id: jobId,
                kind: JobKind.enum.chat,
                ticket: {
                    id: conversationId,
                    key: 'CHAT',
                    title: conversation.title,
                    description: '',
                },
                project,
                // The job is for the worker picked, with its folders filled in already.
                needs: { repos: [], secrets: [], github: null },
                branch: CHAT_BRANCH,
                node: { id: 'chat', title: 'Ask AI' },
                attempt: 1,
                inputs: {},
                agent: null,
                block: null,
                testRun: null,
                runIn: null,
                push: null,
                ciPoll: null,
                branchFrom: null,
                mergeSubTickets: null,
                chat: {
                    conversationId,
                    messageId: answer.id,
                    text: request.text,
                    context: request.context,
                    model: request.model,
                    readCode: request.readCode,
                    resumeSessionId,
                    summary: summaryOf(earlier),
                    limits: settings,
                    editCode: false,
                    mcpServers: [],
                    conductor: null,
                },
            };
            const job = Job.queue({
                id: jobId,
                workspaceId: input.workspaceId,
                ticketId: conversationId,
                workerId: request.workerId,
                runId: answer.id,
                payload,
                now,
            });
            await scope.chats.addMessage(asked);
            await scope.chats.addMessage(answer);
            await scope.jobs.add(job);
            return chatViewOf(conversation, [...earlier, asked, answer]);
        });
    }

    /** Stops the answer that is not over (its job is cancelled); answers the conversation. */
    async stop(input: Member & { conversationId: string }): Promise<ChatConversationView> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        this.assertId(input.conversationId);
        return this.deps.transaction.runLocked(`ticket:${input.conversationId}`, async (scope) => {
            const conversation = await this.ownConversation(scope.chats, input);
            const messages = await scope.chats.listMessages(conversation.id);
            await this.stopRunning(scope, messages);
            return chatViewOf(conversation, messages);
        });
    }

    /** Deletes one of the person's conversations, stopping its answer if one runs. */
    async remove(input: Member & { conversationId: string }): Promise<void> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        this.assertId(input.conversationId);
        await this.deps.transaction.runLocked(`ticket:${input.conversationId}`, async (scope) => {
            const conversation = await this.ownConversation(scope.chats, input);
            await this.stopRunning(scope, await scope.chats.listMessages(conversation.id));
            await scope.chats.deleteConversation(conversation.id);
        });
    }

    /** A person applied a suggestion with the normal editing APIs: its card says so. */
    async markApplied(
        input: Member & {
            conversationId: string;
            suggestionId: string;
            result?: ChatAppliedResult | null;
        },
    ): Promise<ChatConversationView> {
        return this.changeSuggestion(input, (message) =>
            message.markApplied(input.suggestionId, input.result ?? null),
        );
    }

    /** A person dismissed a suggestion: its card folds away. */
    async dismiss(
        input: Member & { conversationId: string; suggestionId: string },
    ): Promise<ChatConversationView> {
        return this.changeSuggestion(input, (message) => message.dismiss(input.suggestionId));
    }

    private async changeSuggestion(
        input: Member & { conversationId: string },
        change: (message: ChatMessage) => boolean,
    ): Promise<ChatConversationView> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        this.assertId(input.conversationId);
        return this.deps.transaction.runLocked(`ticket:${input.conversationId}`, async (scope) => {
            const conversation = await this.ownConversation(scope.chats, input);
            const messages = await scope.chats.listMessages(conversation.id);
            for (const message of messages) {
                if (change(message)) {
                    await scope.chats.saveMessage(message);
                    break;
                }
            }
            return chatViewOf(conversation, messages);
        });
    }

    /**
     * An answer of the person's conversation and its suggestions, for applying proposals:
     * `ChatConversationNotFound` for another person's conversation or a message it does not hold.
     */
    async answer(input: Member & { conversationId: string; messageId: string }): Promise<{
        suggestions: readonly ChatSuggestion[];
        undo: Readonly<Record<string, unknown>>;
    }> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        const conversation = await this.ownConversation(this.deps.chats, input);
        const message = await this.answerIn(this.deps.chats, conversation.id, input.messageId);
        return { suggestions: message.suggestions, undo: message.undoRecords };
    }

    /** Records what applying or undoing did on an answer's proposals; answers the conversation. */
    async recordProposals(
        input: Member & { conversationId: string; messageId: string },
        outcomes: readonly ProposalOutcome[],
    ): Promise<ChatConversationView> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        this.assertId(input.conversationId);
        return this.deps.transaction.runLocked(`ticket:${input.conversationId}`, async (scope) => {
            const conversation = await this.ownConversation(scope.chats, input);
            const message = await this.answerIn(scope.chats, conversation.id, input.messageId);
            for (const outcome of outcomes) {
                if (message.suggestion(outcome.suggestionId) === null) continue;
                switch (outcome.type) {
                    case 'applied':
                        message.recordApplied(outcome.suggestionId, outcome);
                        break;
                    case 'failed':
                        message.recordFailed(outcome.suggestionId, outcome.error);
                        break;
                    case 'undone':
                        message.recordUndone(outcome.suggestionId);
                        break;
                }
            }
            await scope.chats.saveMessage(message);
            return chatViewOf(conversation, await scope.chats.listMessages(conversation.id));
        });
    }

    /** The person's own Ask AI settings (auto-apply off until they turn it on). */
    async personalSettings(input: Member): Promise<ChatPersonalSettings> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        return (
            (await this.deps.chats.getPersonalSettings(input.workspaceId, input.userId)) ?? {
                autoApplySafe: false,
            }
        );
    }

    async updatePersonalSettings(
        input: Member & { settings: ChatPersonalSettings },
    ): Promise<ChatPersonalSettings> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        const settings = ChatPersonalSettings.parse(input.settings);
        await this.deps.chats.savePersonalSettings(
            input.workspaceId,
            input.userId,
            settings,
            this.deps.clock.now(),
        );
        return settings;
    }

    private async answerIn(
        chats: ChatRepository,
        conversationId: string,
        messageId: string,
    ): Promise<ChatMessage> {
        if (!Id.safeParse(messageId).success) throw new ChatConversationNotFound();
        const message = await chats.getMessage(messageId);
        if (message === null || message.conversationId !== conversationId) {
            throw new ChatConversationNotFound();
        }
        return message;
    }

    /** What one message may take in the workspace, for any member. */
    async settings(input: Member): Promise<ChatSettingsValue> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        return (await this.deps.chats.getSettings(input.workspaceId)) ?? DEFAULT_CHAT_SETTINGS;
    }

    /** An Owner or an Admin sets what one message may take. */
    async updateSettings(
        input: Member & { settings: ChatSettingsValue },
    ): Promise<ChatSettingsValue> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        if (!(await this.deps.people.isOwnerOrAdmin(input.userId, input.workspaceId))) {
            throw new NotAllowedToChangeChatSettings();
        }
        const settings = ChatSettings.parse(input.settings);
        await this.deps.chats.saveSettings(input.workspaceId, settings, this.deps.clock.now());
        return settings;
    }

    private assertId(conversationId: string): void {
        // Postgres would fail on a malformed id with its own error (22P02).
        if (!Id.safeParse(conversationId).success) throw new ChatConversationNotFound();
    }

    private async ownConversation(
        chats: ChatRepository,
        input: Member & { conversationId: string },
    ): Promise<ChatConversation> {
        this.assertId(input.conversationId);
        const conversation = await chats.getConversation(input.conversationId);
        if (
            conversation === null ||
            conversation.kind === ChatKind.Agent ||
            !conversation.isOf(input.userId, input.workspaceId)
        ) {
            throw new ChatConversationNotFound();
        }
        return conversation;
    }

    private async stopRunning(scope: RunScope, messages: readonly ChatMessage[]): Promise<void> {
        const now = this.deps.clock.now();
        for (const message of messages) {
            if (message.over) continue;
            message.stop(now);
            await scope.chats.saveMessage(message);
            const job = message.jobId === null ? null : await scope.jobs.get(message.jobId);
            if (job !== null && !job.over) {
                job.cancel(now);
                await scope.jobs.save(job);
                await recordPartialUsage(scope, job, now);
            }
        }
    }

    /**
     * The project whose code Claude may read: the context's (a pipeline's, a ticket's), with
     * its repositories' folders on the worker, the primary one first.
     */
    private async projectToRead(
        input: Member,
        context: SendChatMessageInput['context'],
        workerId: string,
    ): Promise<JobProject> {
        let projectId: string | null = null;
        if (
            context?.kind === ChatContextKind.enum.pipeline ||
            context?.kind === ChatContextKind.enum.project
        ) {
            projectId = context.id;
        }
        if (context?.kind === ChatContextKind.enum.ticket) {
            const ticket = await this.deps.tickets.get(input.workspaceId, context.id);
            projectId = ticket?.projectId ?? null;
        }
        if (projectId === null) throw new ChatNeedsProject();
        const project = await this.deps.projects.get(input.userId, input.workspaceId, projectId);
        if (project.defaultRepos.length === 0) throw new ChatNeedsProject();
        const all = await this.deps.repositories.list(input.workspaceId);
        const repositories: JobRepositorySpec[] = project.defaultRepos.map((key, index) => {
            const repository = all.find((one) => one.key === key);
            const folder = repository?.locations.find((one) => one.workerId === workerId)?.folder;
            if (repository === undefined || folder === undefined) throw new RepositoryNotOnWorker();
            return {
                key,
                name: repository.name,
                folder,
                mainBranch: repository.mainBranch,
                primary: index === 0,
                remoteUrl: repository.remoteUrl,
                useMcpJson: repository.useMcpJson,
            };
        });
        return { id: project.id, repositories };
    }
}
