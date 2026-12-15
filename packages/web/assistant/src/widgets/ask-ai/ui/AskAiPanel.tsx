import { useQuery } from '@tanstack/react-query';
import {
    CHAT_POLL_MS,
    ChatContext,
    type ChatMessage,
    ChatModel,
    isChatMessageOver,
    MAX_CHAT_MESSAGE_LENGTH,
    type Role,
} from '@landed/contracts';
import {
    Button,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
    Switch,
} from '@landed/design-system';
import {
    ApiError,
    takeAskAiRequest,
    useApiClient,
    useAskAiRequest,
    usePageContext,
    type AskAiRequest,
    type PageContextValue,
} from '@landed/web-shell';
import { isOnline, workerQueries } from '@landed/web-workers';
import {
    AtSign,
    History,
    PanelBottom,
    PanelRight,
    Plus,
    SendHorizontal,
    Sparkles,
    Square,
    X,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { chatQueries, formatCost } from '../../../entities/chat';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { useSendChatMessage, useStopChat } from '../api/chat.mutations';
import type { DockSide } from '../model/dock-state';
import { AskAiSettings } from './AskAiSettings';
import { ChatHistory } from './ChatHistory';
import { ChatMessages } from './ChatMessages';
import { ResizeHandle } from './ResizeHandle';

const NOT_FOUND = 404;

/** The API's refusals of a message the panel explains; anything else is "not sent". */
const SEND_FAILURES = [
    'WorkerOffline',
    'ChatBusy',
    'ChatNeedsProject',
    'RepositoryNotOnWorker',
    'ChatTooLong',
] as const;
type SendFailure = (typeof SEND_FAILURES)[number] | 'failed';

const sendFailureOf = (error: unknown): SendFailure => {
    const code = error instanceof ApiError ? error.code : undefined;
    return SEND_FAILURES.find((known) => known === code) ?? 'failed';
};

/** The page's context as a chat context, when it is one Claude can read. */
function chatContextOf(page: PageContextValue | null): ChatContext | null {
    if (page === null) return null;
    const parsed = ChatContext.safeParse({ ...page, title: page.title.slice(0, 200) });
    return parsed.success ? parsed.data : null;
}

/** A page's request as a chat context (with the ticket's step), when Claude can read it. */
function requestContextOf(request: AskAiRequest): ChatContext | null {
    const parsed = ChatContext.safeParse({
        ...request.context,
        title: request.context.title.slice(0, 200),
        step:
            request.context.step === undefined
                ? null
                : { ...request.context.step, title: request.context.step.title.slice(0, 200) },
    });
    return parsed.success ? parsed.data : null;
}

/** Contexts that name a project, whose code Claude may read. */
const CODE_CONTEXTS: readonly ChatContext['kind'][] = ['pipeline', 'ticket', 'project'];


/** One empty list, so the memoised messages do not render again for each keystroke. */
const NO_MESSAGES: readonly ChatMessage[] = [];
export interface AskAiPanelProps {
    readonly workspaceId: string;
    readonly role: Role | undefined;
    readonly side: DockSide;
    readonly size: number;
    readonly conversationId: string | null;
    readonly onConversation: (conversationId: string | null) => void;
    readonly onResize: (size: number) => void;
    readonly onSide: (side: DockSide) => void;
    readonly onClose: () => void;
}

/**
 * The "Ask AI" panel, docked at the right or the bottom of the frame: a conversation with
 * Claude about the workspace, run on a worker the person picks (the first online one by
 * default). The shown page's context is attached to the next message as a chip the person may
 * remove. Enter sends, Shift+Enter starts a new line, Stop ends the answer being written, Esc
 * closes the panel. The answer streams in; the conversation's cost so far shows below it.
 */
export function AskAiPanel({
    workspaceId,
    role,
    side,
    size,
    conversationId,
    onConversation,
    onResize,
    onSide,
    onClose,
}: AskAiPanelProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const api = useApiClient();
    const titleId = useId();
    const inputId = useId();
    const panel = useRef<HTMLElement>(null);
    const input = useRef<HTMLTextAreaElement>(null);
    const [view, setView] = useState<'chat' | 'history'>('chat');
    const [draft, setDraft] = useState('');
    const [workerId, setWorkerId] = useState<string | null>(null);
    const [model, setModel] = useState<ChatModel>(ChatModel.enum.sonnet);
    const [readCode, setReadCode] = useState(false);
    const [dismissed, setDismissed] = useState<string | null>(null);
    const [failure, setFailure] = useState<SendFailure | null>(null);

    const workers = useQuery(workerQueries.list(api, workspaceId));
    const online = (workers.data?.workers ?? []).filter(isOnline);
    const chosenWorker =
        online.find((worker) => worker.id === workerId)?.id ?? online.at(0)?.id ?? null;

    const conversation = useQuery({
        ...chatQueries.detail(api, workspaceId, conversationId ?? ''),
        enabled: conversationId !== null,
        refetchInterval: (query) => {
            const last = query.state.data?.messages.at(-1);
            return last !== undefined && !isChatMessageOver(last.state) ? CHAT_POLL_MS : false;
        },
    });
    const shown = conversationId === null ? undefined : conversation.data;
    const messages = shown?.messages ?? NO_MESSAGES;
    const last = messages.at(-1);
    const running = last !== undefined && !isChatMessageOver(last.state);

    // A conversation deleted elsewhere (or another person's) is gone: start a new one.
    const gone = conversation.error instanceof ApiError && conversation.error.status === NOT_FOUND;
    useEffect(() => {
        if (gone) onConversation(null);
    }, [gone, onConversation]);

    const page = chatContextOf(usePageContext());
    const pageKey = page === null ? null : `${page.kind}:${page.id}`;
    const context = page !== null && pageKey !== dismissed ? page : null;
    const codeAllowed = context !== null && CODE_CONTEXTS.includes(context.kind);

    const send = useSendChatMessage(workspaceId);
    const stop = useStopChat(workspaceId);

    useEffect(() => {
        if (view === 'chat') input.current?.focus();
    }, [view]);

    const submit = async () => {
        const text = draft.trim();
        if (text === '' || running || send.isPending || chosenWorker === null) return;
        setFailure(null);
        try {
            const sent = await send.mutateAsync({
                conversationId,
                workerId: chosenWorker,
                text,
                model,
                readCode: readCode && codeAllowed,
                context,
            });
            setDraft('');
            onConversation(sent.id);
        } catch (error) {
            setFailure(sendFailureOf(error));
        }
    };

    // A page asked a question ("Analyze with AI"): a new conversation with its context, sent at
    // once on the first online worker; with none online, the text waits in the input.
    const request = useAskAiRequest();
    const handled = useRef<number | null>(null);
    useEffect(() => {
        if (request === null || handled.current === request.id || !workers.isSuccess) return;
        if (send.isPending) return;
        handled.current = request.id;
        takeAskAiRequest(request.id);
        setView('chat');
        setFailure(null);
        if (chosenWorker === null) {
            onConversation(null);
            setDraft(request.text);
            return;
        }
        send.mutate(
            {
                conversationId: null,
                workerId: chosenWorker,
                text: request.text.slice(0, MAX_CHAT_MESSAGE_LENGTH),
                model,
                readCode: false,
                context: requestContextOf(request),
            },
            {
                onSuccess: (sent) => onConversation(sent.id),
                onError: (error) => {
                    setDraft(request.text);
                    setFailure(sendFailureOf(error));
                },
            },
        );
    }, [request, workers.isSuccess, chosenWorker, model, send, onConversation]);

    const onInputKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        void submit();
    };

    const onPanelKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        // Esc inside a menu or a list box of the panel closes that first (they are portalled,
        // so not inside the panel's element).
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        if (!(event.target instanceof Node) || !panel.current?.contains(event.target)) return;
        event.preventDefault();
        onClose();
    };

    const startNew = () => {
        onConversation(null);
        setView('chat');
        setFailure(null);
        input.current?.focus();
    };

    const dockClass =
        side === 'right' ? 'fixed inset-y-0 end-0 border-s' : 'fixed inset-x-0 bottom-0 border-t';
    const dockStyle = side === 'right' ? { width: size } : { height: size };

    return (
        <section
            ref={panel}
            aria-labelledby={titleId}
            onKeyDown={onPanelKeyDown}
            style={dockStyle}
            className={`${dockClass} z-40 flex flex-col border-line-2 bg-card text-foreground shadow-popover`}
        >
            <ResizeHandle side={side} size={size} onResize={onResize} />
            <header className="flex min-h-12 items-center gap-1 border-b border-line px-3">
                <Sparkles aria-hidden="true" className="size-4 shrink-0 text-link" />
                <h2 id={titleId} className="min-w-0 flex-1 truncate text-h4">
                    {view === 'history'
                        ? t('panel.historyTitle')
                        : (shown?.title ?? t('panel.title'))}
                </h2>
                <Button variant="ghost" size="sm" onClick={startNew} aria-label={t('panel.new')}>
                    <Plus aria-hidden="true" />
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('panel.history')}
                    aria-pressed={view === 'history'}
                    onClick={() => setView(view === 'history' ? 'chat' : 'history')}
                >
                    <History aria-hidden="true" />
                </Button>
                <AskAiSettings workspaceId={workspaceId} />
                <Button
                    variant="ghost"
                    size="sm"
                    aria-label={side === 'right' ? t('panel.dockBottom') : t('panel.dockRight')}
                    onClick={() => onSide(side === 'right' ? 'bottom' : 'right')}
                >
                    {side === 'right' ? (
                        <PanelBottom aria-hidden="true" />
                    ) : (
                        <PanelRight aria-hidden="true" />
                    )}
                </Button>
                <Button variant="ghost" size="sm" onClick={onClose} aria-label={t('panel.close')}>
                    <X aria-hidden="true" />
                </Button>
            </header>

            {view === 'history' ? (
                <ChatHistory
                    workspaceId={workspaceId}
                    currentId={conversationId}
                    onOpen={(id) => {
                        onConversation(id);
                        setView('chat');
                    }}
                    onDeleted={(id) => {
                        if (id === conversationId) onConversation(null);
                    }}
                />
            ) : messages.length === 0 ? (
                <div className="grid min-h-0 flex-1 content-center justify-items-center gap-2 overflow-y-auto px-6 py-6 text-center">
                    <Sparkles aria-hidden="true" className="size-6 text-link" />
                    <p className="text-body font-medium">{t('panel.emptyTitle')}</p>
                    <p className="max-w-80 text-small text-muted-foreground">
                        {t('panel.emptyHint')}
                    </p>
                </div>
            ) : (
                <ChatMessages
                    workspaceId={workspaceId}
                    conversationId={shown?.id ?? ''}
                    messages={messages}
                    role={role}
                />
            )}

            {view === 'chat' && (
                <form
                    className="grid gap-2 border-t border-line px-3 pt-2 pb-3"
                    aria-label={t('panel.composer')}
                    onSubmit={(event) => {
                        event.preventDefault();
                        void submit();
                    }}
                >
                    {context !== null && (
                        <div className="flex min-w-0">
                            <span className="inline-flex max-w-full min-w-0 items-center gap-1 rounded-full border border-line-2 bg-raised py-0.5 ps-2 pe-0.5 text-caption">
                                <AtSign
                                    aria-hidden="true"
                                    className="size-3 shrink-0 text-muted-foreground"
                                />
                                <span className="truncate">
                                    {t('context.chip', {
                                        kind: t(`context.kind.${context.kind}`),
                                        title: context.title,
                                    })}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setDismissed(pageKey);
                                        input.current?.focus();
                                    }}
                                    aria-label={t('context.remove', { title: context.title })}
                                    className="grid size-5 shrink-0 place-items-center rounded-full text-muted-foreground outline-none hover:bg-active-bg hover:text-foreground focus-visible:shadow-focus"
                                >
                                    <X aria-hidden="true" className="size-3" />
                                </button>
                            </span>
                        </div>
                    )}
                    <label htmlFor={inputId} className="sr-only">
                        {t('panel.input')}
                    </label>
                    <textarea
                        id={inputId}
                        ref={input}
                        value={draft}
                        rows={3}
                        maxLength={MAX_CHAT_MESSAGE_LENGTH}
                        placeholder={t('panel.placeholder')}
                        aria-describedby={`${inputId}-hint`}
                        onChange={(event) => {
                            setDraft(event.target.value);
                            setFailure(null);
                        }}
                        onKeyDown={onInputKeyDown}
                        className="max-h-48 min-h-16 w-full resize-none rounded-ctl border border-control bg-background px-3 py-2 text-body text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-indicator focus-visible:shadow-focus-control"
                    />
                    <p id={`${inputId}-hint`} className="sr-only">
                        {t('panel.inputHint')}
                    </p>
                    {failure !== null && (
                        <p role="alert" className="text-small text-err-text">
                            {t(`send.${failure}`)}
                        </p>
                    )}
                    {workers.isSuccess && online.length === 0 && (
                        <p className="text-small text-warn-text">{t('panel.noWorkerOnline')}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                        <Select
                            value={chosenWorker ?? undefined}
                            onValueChange={setWorkerId}
                            disabled={online.length === 0}
                        >
                            <SelectTrigger
                                inputSize="sm"
                                aria-label={t('panel.worker')}
                                className="w-auto max-w-40 min-w-0"
                            >
                                <SelectValue placeholder={t('panel.pickWorker')} />
                            </SelectTrigger>
                            <SelectContent>
                                {online.map((worker) => (
                                    <SelectItem key={worker.id} value={worker.id}>
                                        {worker.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <Select
                            value={model}
                            onValueChange={(value) => setModel(ChatModel.parse(value))}
                        >
                            <SelectTrigger
                                inputSize="sm"
                                aria-label={t('panel.model')}
                                className="w-auto"
                            >
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {ChatModel.options.map((option) => (
                                    <SelectItem key={option} value={option}>
                                        {t(`model.${option}`)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <span className="ms-auto flex items-center gap-2">
                            {running ? (
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    loading={stop.isPending}
                                    loadingLabel={t('panel.stopping')}
                                    onClick={() => {
                                        if (shown !== undefined) stop.mutate(shown.id);
                                    }}
                                >
                                    <Square aria-hidden="true" className="fill-current" />
                                    {t('panel.stop')}
                                </Button>
                            ) : (
                                <Button
                                    type="submit"
                                    size="sm"
                                    loading={send.isPending}
                                    loadingLabel={t('panel.sending')}
                                    disabled={draft.trim() === '' || chosenWorker === null}
                                >
                                    <SendHorizontal aria-hidden="true" />
                                    {t('panel.send')}
                                </Button>
                            )}
                        </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-muted-foreground">
                        <label
                            className={`inline-flex items-center gap-2 ${codeAllowed ? '' : 'opacity-60'}`}
                        >
                            <Switch
                                checked={readCode && codeAllowed}
                                disabled={!codeAllowed}
                                onChange={(event) => setReadCode(event.target.checked)}
                                aria-describedby={codeAllowed ? undefined : `${inputId}-code`}
                            />
                            {t('panel.readCode')}
                        </label>
                        {!codeAllowed && (
                            <span id={`${inputId}-code`} className="sr-only">
                                {t('panel.readCodeNeedsProject')}
                            </span>
                        )}
                        {shown !== undefined && (
                            <span>{t('panel.cost', { cost: formatCost(shown.costUsd) })}</span>
                        )}
                    </div>
                </form>
            )}
        </section>
    );
}
