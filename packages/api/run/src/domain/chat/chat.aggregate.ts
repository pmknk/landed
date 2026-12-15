import {
    AgentChatStatus,
    ChatMessageState,
    ChatRole,
    isChatMessageOver,
    MAX_CHAT_ANSWER_LENGTH,
    MAX_CHAT_SUGGESTIONS,
    MAX_CHAT_TITLE_LENGTH,
    MAX_JOB_STATUS_LINE_LENGTH,
    MAX_CHAT_STEPS,
    type AgentChatAgent,
    type AgentChatTicket,
    type AgentMcpServer,
    type AgentModel,
    type ChatAppliedResult,
    type ChatContext,
    type ChatQuestion,
    type ChatStep,
    type ChatSuggestion,
} from '@landed/contracts';

/** What a conversation is: an "Ask AI" one, or a chat with an agent (the Chats page). */
export const ChatKind = { AskAi: 'askAi', Agent: 'agent', Conductor: 'conductor' } as const;
export type ChatKind = (typeof ChatKind)[keyof typeof ChatKind];

/** What a chat with an agent holds besides a conversation's fields. */
export interface AgentChatProps {
    readonly agent: AgentChatAgent;
    readonly projectId: string | null;
    readonly spendLimitUsd: number;
    readonly memoryIds: readonly string[];
    readonly editCode: boolean;
    /** MCP servers the chat attaches besides its agent's; they apply from the next message. */
    readonly mcpServers: readonly AgentMcpServer[];
    readonly ticket: AgentChatTicket | null;
    /** Its worker was switched: the next message starts a new session, not a resume. */
    readonly freshSession: boolean;
}

/** Everything a conversation holds, as it is stored. */
export interface ChatConversationProps {
    readonly id: string;
    readonly workspaceId: string;
    /** The person it belongs to: no one else reads it. */
    readonly userId: string;
    readonly title: string;
    /** The worker its last message went to. */
    readonly workerId: string;
    /** What its answers cost so far, in US dollars. */
    readonly costUsd: number;
    readonly createdAt: Date;
    readonly updatedAt: Date;
    readonly kind: ChatKind;
    /** A chat with an agent: its agent, project, limit, pins and ticket; null for Ask AI. */
    readonly agentChat: AgentChatProps | null;
}

/** A conversation's title: the first line of its first message, cut short. */
export function chatTitleOf(text: string): string {
    const line = (text.trim().split('\n')[0] ?? '').replace(/\s+/g, ' ').trim();
    return line.length > MAX_CHAT_TITLE_LENGTH
        ? `${line.slice(0, MAX_CHAT_TITLE_LENGTH - 1)}…`
        : line;
}

/** An "Ask AI" conversation of one person. Its messages are stored on their own. */
export class ChatConversation {
    private constructor(private props: ChatConversationProps) {}

    static start(props: {
        id: string;
        workspaceId: string;
        userId: string;
        firstMessage: string;
        workerId: string;
        now: Date;
    }): ChatConversation {
        return new ChatConversation({
            id: props.id,
            workspaceId: props.workspaceId,
            userId: props.userId,
            title: chatTitleOf(props.firstMessage),
            workerId: props.workerId,
            costUsd: 0,
            createdAt: props.now,
            updatedAt: props.now,
            kind: ChatKind.AskAi,
            agentChat: null,
        });
    }

    /** A chat with an agent (the Chats page), titled by its first message. */
    static startWithAgent(props: {
        id: string;
        workspaceId: string;
        userId: string;
        firstMessage: string;
        workerId: string;
        agentChat: Omit<AgentChatProps, 'ticket' | 'freshSession'>;
        now: Date;
    }): ChatConversation {
        return new ChatConversation({
            id: props.id,
            workspaceId: props.workspaceId,
            userId: props.userId,
            title: chatTitleOf(props.firstMessage),
            workerId: props.workerId,
            costUsd: 0,
            createdAt: props.now,
            updatedAt: props.now,
            kind: ChatKind.Agent,
            agentChat: { ...props.agentChat, ticket: null, freshSession: false },
        });
    }

    /** A Conductor session's Planner conversation, titled by the session's goal. */
    static startConductor(props: {
        id: string;
        workspaceId: string;
        userId: string;
        title: string;
        workerId: string;
        now: Date;
    }): ChatConversation {
        return new ChatConversation({
            id: props.id,
            workspaceId: props.workspaceId,
            userId: props.userId,
            title: chatTitleOf(props.title),
            workerId: props.workerId,
            costUsd: 0,
            createdAt: props.now,
            updatedAt: props.now,
            kind: ChatKind.Conductor,
            agentChat: null,
        });
    }

    /** A conversation as it was stored; for repositories only. */
    static restore(props: ChatConversationProps): ChatConversation {
        return new ChatConversation(props);
    }

    get id(): string {
        return this.props.id;
    }
    get workspaceId(): string {
        return this.props.workspaceId;
    }
    get userId(): string {
        return this.props.userId;
    }
    get title(): string {
        return this.props.title;
    }
    get workerId(): string {
        return this.props.workerId;
    }
    get costUsd(): number {
        return this.props.costUsd;
    }
    get createdAt(): Date {
        return this.props.createdAt;
    }
    get updatedAt(): Date {
        return this.props.updatedAt;
    }
    get kind(): ChatKind {
        return this.props.kind;
    }
    get agentChat(): AgentChatProps | null {
        return this.props.agentChat;
    }

    /** What is left of a chat's spend limit, in US dollars (never below 0). */
    get spendLeftUsd(): number {
        const limit = this.props.agentChat?.spendLimitUsd ?? 0;
        return Math.max(0, Math.round((limit - this.props.costUsd) * 100) / 100);
    }

    /** A person renamed it. */
    rename(title: string, now: Date): void {
        this.props = { ...this.props, title: title.trim(), updatedAt: now };
    }

    /** A chat's pinned memories, its MCP servers, or its spend limit changed. */
    changeAgentChat(
        change: {
            memoryIds?: readonly string[];
            mcpServers?: readonly AgentMcpServer[];
            spendLimitUsd?: number;
        },
        now: Date,
    ): void {
        const agentChat = this.props.agentChat;
        if (agentChat === null) return;
        this.props = {
            ...this.props,
            agentChat: {
                ...agentChat,
                memoryIds: change.memoryIds ?? agentChat.memoryIds,
                mcpServers: change.mcpServers ?? agentChat.mcpServers,
                spendLimitUsd: change.spendLimitUsd ?? agentChat.spendLimitUsd,
            },
            updatedAt: now,
        };
    }

    /**
     * The chat moves to another worker: its `claude` session stays on the old one, so the
     * next message starts a new session with the conversation so far.
     */
    moveTo(workerId: string, now: Date): void {
        const agentChat = this.props.agentChat;
        if (agentChat === null || workerId === this.props.workerId) return;
        this.props = {
            ...this.props,
            workerId,
            agentChat: { ...agentChat, freshSession: true },
            updatedAt: now,
        };
    }

    /** A message started the new session the switch asked for. */
    sessionStarted(): void {
        const agentChat = this.props.agentChat;
        if (agentChat === null || !agentChat.freshSession) return;
        this.props = { ...this.props, agentChat: { ...agentChat, freshSession: false } };
    }

    /** A ticket was made from the chat. */
    linkTicket(ticket: AgentChatTicket, now: Date): void {
        const agentChat = this.props.agentChat;
        if (agentChat === null) return;
        this.props = { ...this.props, agentChat: { ...agentChat, ticket }, updatedAt: now };
    }

    /** Where a chat is, from its last message: answering, waiting for its person, or not. */
    statusOf(last: ChatMessage | undefined): AgentChatStatus {
        if (last !== undefined && !last.over) {
            return last.question !== null && last.question.answer === null
                ? AgentChatStatus.enum.waiting
                : AgentChatStatus.enum.answering;
        }
        return this.props.agentChat?.ticket != null
            ? AgentChatStatus.enum.ticket
            : AgentChatStatus.enum.idle;
    }

    /** Whether it belongs to this person of this workspace. */
    isOf(userId: string, workspaceId: string): boolean {
        return this.props.userId === userId && this.props.workspaceId === workspaceId;
    }

    /** A message went to `workerId`. */
    touch(workerId: string, now: Date): void {
        this.props = { ...this.props, workerId, updatedAt: now };
    }

    /** An answer cost this much. */
    spend(costUsd: number | null, now: Date): void {
        if (costUsd === null || costUsd <= 0) return;
        this.props = { ...this.props, costUsd: this.props.costUsd + costUsd, updatedAt: now };
    }
}

/** Everything a message holds, as it is stored. */
export interface ChatMessageProps {
    readonly id: string;
    readonly conversationId: string;
    readonly role: ChatRole;
    readonly text: string;
    readonly state: ChatMessageState;
    readonly statusLine: string | null;
    readonly model: AgentModel;
    readonly readCode: boolean;
    readonly context: ChatContext | null;
    readonly suggestions: readonly ChatSuggestion[];
    readonly costUsd: number | null;
    readonly turns: number | null;
    readonly sessionId: string | null;
    readonly newSession: boolean;
    readonly error: string | null;
    /** An answer's job; null for a person's message. */
    readonly jobId: string | null;
    /** An agent chat's answer: the tools it used, in order. */
    readonly steps: readonly ChatStep[];
    /** An agent chat's answer: the question it asked and its answer. */
    readonly question: ChatQuestion | null;
    /**
     * What Undo needs to put back each applied proposal, by suggestion id (the API's own
     * snapshots; never sent to the panel). Missing on messages from before proposals.
     */
    readonly undo?: Readonly<Record<string, unknown>>;
    readonly createdAt: Date;
    readonly finishedAt: Date | null;
}

/** What an answer ended with. */
export interface ChatAnswerEnd {
    readonly text?: string;
    readonly suggestions?: readonly ChatSuggestion[];
    readonly steps?: readonly ChatStep[];
    readonly costUsd: number | null;
    readonly turns: number | null;
    readonly sessionId: string | null;
    readonly newSession?: boolean;
    readonly error?: string | null;
}

const cutAnswer = (text: string): string => text.slice(0, MAX_CHAT_ANSWER_LENGTH);

/**
 * One message: a person's (done when it is sent), or Claude's answer, queued with its job,
 * then running while its text streams in, until it is done, failed or stopped.
 */
export class ChatMessage {
    private constructor(private props: ChatMessageProps) {}

    /** A person's message. */
    static fromPerson(props: {
        id: string;
        conversationId: string;
        text: string;
        model: AgentModel;
        readCode: boolean;
        context: ChatContext | null;
        now: Date;
    }): ChatMessage {
        return new ChatMessage({
            ...props,
            steps: [],
            question: null,
            role: ChatRole.enum.user,
            state: ChatMessageState.enum.done,
            statusLine: null,
            suggestions: [],
            costUsd: null,
            turns: null,
            sessionId: null,
            newSession: false,
            error: null,
            jobId: null,
            createdAt: props.now,
            finishedAt: props.now,
        });
    }

    /** Claude's answer, queued with its job. */
    static answer(props: {
        id: string;
        conversationId: string;
        model: AgentModel;
        readCode: boolean;
        context: ChatContext | null;
        jobId: string;
        now: Date;
    }): ChatMessage {
        return new ChatMessage({
            ...props,
            steps: [],
            question: null,
            role: ChatRole.enum.assistant,
            text: '',
            state: ChatMessageState.enum.queued,
            statusLine: null,
            suggestions: [],
            costUsd: null,
            turns: null,
            sessionId: null,
            newSession: false,
            error: null,
            createdAt: props.now,
            finishedAt: null,
        });
    }

    /** A message as it was stored; for repositories only. */
    static restore(props: ChatMessageProps): ChatMessage {
        return new ChatMessage(props);
    }

    get id(): string {
        return this.props.id;
    }
    get conversationId(): string {
        return this.props.conversationId;
    }
    get role(): ChatRole {
        return this.props.role;
    }
    get text(): string {
        return this.props.text;
    }
    get state(): ChatMessageState {
        return this.props.state;
    }
    get statusLine(): string | null {
        return this.props.statusLine;
    }
    get steps(): readonly ChatStep[] {
        return this.props.steps;
    }
    get question(): ChatQuestion | null {
        return this.props.question;
    }
    get model(): AgentModel {
        return this.props.model;
    }
    get readCode(): boolean {
        return this.props.readCode;
    }
    get context(): ChatContext | null {
        return this.props.context;
    }
    get suggestions(): readonly ChatSuggestion[] {
        return this.props.suggestions;
    }
    get costUsd(): number | null {
        return this.props.costUsd;
    }
    get turns(): number | null {
        return this.props.turns;
    }
    get sessionId(): string | null {
        return this.props.sessionId;
    }
    get newSession(): boolean {
        return this.props.newSession;
    }
    get error(): string | null {
        return this.props.error;
    }
    get jobId(): string | null {
        return this.props.jobId;
    }
    get createdAt(): Date {
        return this.props.createdAt;
    }
    get finishedAt(): Date | null {
        return this.props.finishedAt;
    }
    get over(): boolean {
        return isChatMessageOver(this.props.state);
    }

    /** The worker claimed its job. */
    start(): void {
        if (this.over) return;
        this.props = { ...this.props, state: ChatMessageState.enum.running };
    }

    /** The answer so far, its suggestions so far and what Claude is doing. */
    stream(
        progress:
            | {
                  text: string;
                  suggestions: readonly ChatSuggestion[];
                  steps?: readonly ChatStep[];
              }
            | undefined,
        statusLine: string | null | undefined,
    ): void {
        if (this.over) return;
        const status =
            statusLine === undefined
                ? this.props.statusLine
                : statusLine === null
                  ? null
                  : statusLine.replace(/\s+/g, ' ').trim().slice(0, MAX_JOB_STATUS_LINE_LENGTH);
        this.props = {
            ...this.props,
            state: ChatMessageState.enum.running,
            statusLine: status,
            ...(progress === undefined
                ? {}
                : {
                      text: cutAnswer(progress.text),
                      suggestions: progress.suggestions.slice(0, MAX_CHAT_SUGGESTIONS),
                      ...(progress.steps === undefined || progress.steps.length === 0
                          ? {}
                          : { steps: progress.steps.slice(-MAX_CHAT_STEPS) }),
                  }),
        };
    }

    /** The agent asked its person a question; the chat waits for the answer. */
    ask(question: ChatQuestion): void {
        if (this.over) return;
        this.props = { ...this.props, question, statusLine: null };
    }

    /** Whether the agent waits for an answer to this question. */
    waitsFor(questionId: string): boolean {
        const question = this.props.question;
        return (
            !this.over &&
            question !== null &&
            question.id === questionId &&
            question.answer === null
        );
    }

    /** The person answered the open question. */
    answerQuestion(text: string, now: Date): void {
        const question = this.props.question;
        if (question === null || question.answer !== null) return;
        this.props = {
            ...this.props,
            question: { ...question, answer: text, answeredAt: now.toISOString() },
            statusLine: 'Back at work',
        };
    }

    /** Its job finished with the whole answer. */
    finish(end: ChatAnswerEnd, now: Date): void {
        this.end(ChatMessageState.enum.done, end, now);
    }

    /** Its job failed: what streamed in stays, with why. */
    fail(end: ChatAnswerEnd, now: Date): void {
        this.end(ChatMessageState.enum.failed, end, now);
    }

    /** A person pressed Stop. */
    stop(now: Date): void {
        this.end(
            ChatMessageState.enum.stopped,
            { costUsd: null, turns: null, sessionId: null },
            now,
        );
    }

    /** Its worker stopped reporting. */
    lose(now: Date): void {
        this.end(
            ChatMessageState.enum.failed,
            {
                costUsd: null,
                turns: null,
                sessionId: null,
                error: 'The worker stopped reporting.',
            },
            now,
        );
    }

    /**
     * A person applied one of its suggestions, with what that made (a new item's id, where it
     * went); false when it has no such suggestion.
     */
    markApplied(suggestionId: string, result: ChatAppliedResult | null = null): boolean {
        if (!this.props.suggestions.some(({ id }) => id === suggestionId)) return false;
        this.props = {
            ...this.props,
            suggestions: this.props.suggestions.map((suggestion) =>
                suggestion.id === suggestionId
                    ? { ...suggestion, applied: true, dismissed: false, result }
                    : suggestion,
            ),
        };
        return true;
    }

    /** The snapshot Undo needs for an applied proposal; null when none was kept. */
    undoOf(suggestionId: string): unknown {
        return this.props.undo?.[suggestionId] ?? null;
    }

    get undoRecords(): Readonly<Record<string, unknown>> {
        return this.props.undo ?? {};
    }

    /** A suggestion of this answer, by id. */
    suggestion(suggestionId: string): ChatSuggestion | null {
        return this.props.suggestions.find(({ id }) => id === suggestionId) ?? null;
    }

    /**
     * The API applied a proposal: what it made, whether Undo can put it back (with the snapshot
     * it needs), and whether auto-apply did it.
     */
    recordApplied(
        suggestionId: string,
        outcome: {
            result: ChatAppliedResult | null;
            undo: unknown;
            autoApplied: boolean;
        },
    ): void {
        const undo = { ...(this.props.undo ?? {}) };
        if (outcome.undo === null) delete undo[suggestionId];
        else undo[suggestionId] = outcome.undo;
        this.props = {
            ...this.props,
            undo,
            suggestions: this.props.suggestions.map((suggestion) =>
                suggestion.id === suggestionId
                    ? {
                          ...suggestion,
                          applied: true,
                          dismissed: false,
                          undone: false,
                          error: null,
                          result: outcome.result,
                          autoApplied: outcome.autoApplied,
                          canUndo: outcome.undo !== null,
                      }
                    : suggestion,
            ),
        };
    }

    /** Applying a proposal failed, with why; nothing of it was applied. */
    recordFailed(suggestionId: string, error: string): void {
        this.props = {
            ...this.props,
            suggestions: this.props.suggestions.map((suggestion) =>
                suggestion.id === suggestionId
                    ? { ...suggestion, error: error.slice(0, 1_000) }
                    : suggestion,
            ),
        };
    }

    /** Undo put an applied proposal back: it may be applied again. */
    recordUndone(suggestionId: string): void {
        const undo = { ...(this.props.undo ?? {}) };
        delete undo[suggestionId];
        this.props = {
            ...this.props,
            undo,
            suggestions: this.props.suggestions.map((suggestion) =>
                suggestion.id === suggestionId
                    ? {
                          ...suggestion,
                          applied: false,
                          undone: true,
                          canUndo: false,
                          autoApplied: false,
                          error: null,
                      }
                    : suggestion,
            ),
        };
    }

    /** A person dismissed one of its suggestions; false when it has no such suggestion. */
    dismiss(suggestionId: string): boolean {
        if (!this.props.suggestions.some(({ id }) => id === suggestionId)) return false;
        this.props = {
            ...this.props,
            suggestions: this.props.suggestions.map((suggestion) =>
                suggestion.id === suggestionId ? { ...suggestion, dismissed: true } : suggestion,
            ),
        };
        return true;
    }

    private end(state: ChatMessageState, end: ChatAnswerEnd, now: Date): void {
        if (this.over) return;
        this.props = {
            ...this.props,
            state,
            statusLine: null,
            text: end.text === undefined ? this.props.text : cutAnswer(end.text),
            suggestions:
                end.suggestions === undefined
                    ? this.props.suggestions
                    : end.suggestions.slice(0, MAX_CHAT_SUGGESTIONS),
            steps:
                end.steps === undefined || end.steps.length === 0
                    ? this.props.steps
                    : end.steps.slice(-MAX_CHAT_STEPS),
            costUsd: end.costUsd ?? this.props.costUsd,
            turns: end.turns ?? this.props.turns,
            sessionId: end.sessionId ?? this.props.sessionId,
            newSession: end.newSession ?? this.props.newSession,
            error: end.error ?? null,
            finishedAt: now,
        };
    }
}
