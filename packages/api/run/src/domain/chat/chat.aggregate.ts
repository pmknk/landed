import {
    ChatMessageState,
    ChatRole,
    isChatMessageOver,
    MAX_CHAT_ANSWER_LENGTH,
    MAX_CHAT_SUGGESTIONS,
    MAX_CHAT_TITLE_LENGTH,
    MAX_JOB_STATUS_LINE_LENGTH,
    type ChatAppliedResult,
    type ChatContext,
    type ChatModel,
    type ChatSuggestion,
} from '@landed/contracts';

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
    readonly model: ChatModel;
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
    readonly createdAt: Date;
    readonly finishedAt: Date | null;
}

/** What an answer ended with. */
export interface ChatAnswerEnd {
    readonly text?: string;
    readonly suggestions?: readonly ChatSuggestion[];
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
        model: ChatModel;
        readCode: boolean;
        context: ChatContext | null;
        now: Date;
    }): ChatMessage {
        return new ChatMessage({
            ...props,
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
        model: ChatModel;
        readCode: boolean;
        context: ChatContext | null;
        jobId: string;
        now: Date;
    }): ChatMessage {
        return new ChatMessage({
            ...props,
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
    get model(): ChatModel {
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
        progress: { text: string; suggestions: readonly ChatSuggestion[] } | undefined,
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
                  }),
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
            costUsd: end.costUsd ?? this.props.costUsd,
            turns: end.turns ?? this.props.turns,
            sessionId: end.sessionId ?? this.props.sessionId,
            newSession: end.newSession ?? this.props.newSession,
            error: end.error ?? null,
            finishedAt: now,
        };
    }
}
