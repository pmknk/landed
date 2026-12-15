import { isChatMessageOver, type ChatMessage, type Role } from '@landed/contracts';
import { Spinner, enter, useAppeared, useArrivals, useReducedMotion } from '@landed/design-system';
import { TranslatedMarkdown } from '@landed/web-shell';
import { Link } from '@tanstack/react-router';
import { AtSign, RotateCcw, ScrollText, Sparkles } from 'lucide-react';
import { memo, useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { formatCost } from '../../../entities/chat';
import { ChangeSet } from '../../../features/apply-suggestion';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { runLinkOf } from '../../../shared/lib/run-links';

/** A link of an answer to a ticket's Run tab (a step, an entry), followed inside the app. */
function renderRunLink(href: string, children: ReactNode): ReactNode | null {
    const link = runLinkOf(href);
    if (link === null) return null;
    return (
        <Link
            to="/projects/$projectId/tickets/$ticketNumber"
            params={{ projectId: link.projectId, ticketNumber: link.ticketNumber }}
            search={{
                tab: 'run',
                ...(link.step === null ? {} : { step: link.step }),
                ...(link.entry === null ? {} : { entry: Number(link.entry) }),
            }}
            className="inline-flex items-baseline gap-0.5"
        >
            <ScrollText aria-hidden="true" className="size-3 shrink-0 self-center" />
            {children}
        </Link>
    );
}

export interface ChatMessagesProps {
    readonly workspaceId: string;
    readonly conversationId: string;
    readonly messages: readonly ChatMessage[];
    readonly role: Role | undefined;
}

/** How close to the end of the list counts as "reading the latest", in CSS px. */
const NEAR_END = 80;

/**
 * The latest messages always lay out; older ones skip layout and paint while off screen
 * (`content-visibility: auto`), so a long conversation stays light to type in.
 */
const ALWAYS_LAID_OUT = 4;
const OFFSCREEN_SKIP = '[content-visibility:auto] [contain-intrinsic-size:auto_240px]';

/**
 * The conversation: the person's messages and Claude's answers, the answer being written
 * growing as it streams. It is a log: a screen reader reads each answer once it is complete
 * (busy while it streams). It keeps to the latest message while the person reads there.
 */
// Memoised: the panel keeps the draft, so each keystroke renders the panel; the messages (and
// their Markdown) render again only when they change.
export const ChatMessages = memo(function ChatMessages({
    workspaceId,
    conversationId,
    messages,
    role,
}: ChatMessagesProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const list = useRef<HTMLDivElement>(null);
    const atEnd = useRef(true);
    const lastTop = useRef(0);
    const drawn = useRef(false);
    const reducedMotion = useReducedMotion();
    const last = messages.at(-1);
    const running = last !== undefined && !isChatMessageOver(last.state);
    // Messages that arrive while the conversation is open slide in; the ones it opened with
    // (from the cache too) do not.
    const isNew = useArrivals(
        messages.map(({ id }) => id),
        { scope: conversationId },
    );

    // Another conversation opens at its end, without a glide.
    useEffect(() => {
        drawn.current = false;
        atEnd.current = true;
    }, [conversationId]);
    // Keeps to the latest message while the person reads there: it jumps there when the
    // conversation opens (or the end is far), and glides when a message or a few lines arrive.
    useEffect(() => {
        const element = list.current;
        if (element === null || !atEnd.current) return;
        const gap = element.scrollHeight - element.clientHeight - element.scrollTop;
        if (gap <= 1) return;
        if (!drawn.current || reducedMotion || gap > element.clientHeight) {
            element.scrollTop = element.scrollHeight;
        } else {
            element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' });
        }
    }, [messages, reducedMotion]);
    useEffect(() => {
        drawn.current = true;
    }, [conversationId]);

    return (
        <div
            ref={list}
            role="log"
            aria-label={t('panel.messages')}
            aria-busy={running}
            onScroll={(event) => {
                const element = event.currentTarget;
                const near =
                    element.scrollHeight - element.scrollTop - element.clientHeight < NEAR_END;
                // Moving down (a glide to the end included) never stops the following; the
                // reader scrolling up away from the end does.
                if (near || element.scrollTop < lastTop.current) atEnd.current = near;
                lastTop.current = element.scrollTop;
            }}
            className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4"
        >
            {messages.map((message, index) =>
                message.role === 'user' ? (
                    <PersonMessage
                        key={message.id}
                        message={message}
                        skipOffscreen={index < messages.length - ALWAYS_LAID_OUT}
                        entering={isNew(message.id)}
                    />
                ) : (
                    <AnswerMessage
                        key={message.id}
                        workspaceId={workspaceId}
                        conversationId={conversationId}
                        message={message}
                        role={role}
                        skipOffscreen={index < messages.length - ALWAYS_LAID_OUT}
                        entering={isNew(message.id)}
                    />
                ),
            )}
        </div>
    );
});

const PersonMessage = memo(function PersonMessage({
    message,
    skipOffscreen,
    entering,
}: {
    readonly message: ChatMessage;
    readonly skipOffscreen: boolean;
    readonly entering: boolean;
}) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    return (
        <div
            {...enter(entering && !skipOffscreen)}
            className={`ms-8 grid justify-items-end gap-1 ${skipOffscreen ? OFFSCREEN_SKIP : ''}`}
        >
            <h3 className="sr-only">{t('message.you')}</h3>
            <p className="max-w-full rounded-ctl bg-active-bg px-3 py-2 text-body whitespace-pre-wrap [overflow-wrap:anywhere]">
                {message.text}
            </p>
            {message.context !== null && (
                <p className="inline-flex max-w-full items-center gap-1 text-[0.75rem] text-muted-foreground">
                    <AtSign aria-hidden="true" className="size-3 shrink-0" />
                    <span className="truncate">
                        {t('context.chip', {
                            kind: t(`context.kind.${message.context.kind}`),
                            title:
                                message.context.step === null
                                    ? message.context.title
                                    : `${message.context.title} · ${message.context.step.title}`,
                        })}
                    </span>
                </p>
            )}
        </div>
    );
});

const AnswerMessage = memo(function AnswerMessage({
    workspaceId,
    conversationId,
    message,
    role,
    skipOffscreen,
    entering,
}: {
    readonly skipOffscreen: boolean;
    readonly entering: boolean;
    readonly workspaceId: string;
    readonly conversationId: string;
    readonly message: ChatMessage;
    readonly role: Role | undefined;
}) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const over = isChatMessageOver(message.state);
    // What appears inside an answer already on screen fades in: its first words, its changes.
    const textAppeared = useAppeared(message.text !== '');
    const changesAppeared = useAppeared(message.suggestions.length > 0);
    return (
        <div
            {...enter(entering && !skipOffscreen)}
            className={`grid min-w-0 gap-2 ${skipOffscreen ? OFFSCREEN_SKIP : ''}`}
        >
            <h3 className="flex items-center gap-1.5 text-[0.75rem] font-semibold text-muted-foreground">
                <Sparkles aria-hidden="true" className="size-3.5 text-link" />
                {t('message.claude')}
            </h3>
            {message.newSession && (
                <p className="inline-flex items-center gap-1.5 text-[0.75rem] text-warn-text">
                    <RotateCcw aria-hidden="true" className="size-3" />
                    {t('message.newSession')}
                </p>
            )}
            {message.text !== '' && (
                <div className="min-w-0" {...enter(textAppeared)}>
                    <TranslatedMarkdown
                        compact
                        className="min-w-0 text-body"
                        renderLink={renderRunLink}
                    >
                        {message.text}
                    </TranslatedMarkdown>
                </div>
            )}
            {!over && (
                <p className="flex items-center gap-2 text-small text-muted-foreground">
                    <Spinner className="size-3.5" />
                    {message.state === 'queued'
                        ? t('message.queued')
                        : (message.statusLine ?? t('message.thinking'))}
                </p>
            )}
            {message.state === 'failed' && (
                <p className="rounded-sm bg-err-bg px-2 py-1 text-small text-err-text">
                    {message.error ?? t('message.failed')}
                </p>
            )}
            {message.state === 'stopped' && (
                <p className="text-small text-muted-foreground italic">{t('message.stopped')}</p>
            )}
            {message.suggestions.length > 0 && (
                <div className="min-w-0" {...enter(changesAppeared)}>
                    <ChangeSet
                        workspaceId={workspaceId}
                        conversationId={conversationId}
                        messageId={message.id}
                        suggestions={message.suggestions}
                        role={role}
                        over={over}
                    />
                </div>
            )}
            {over && message.costUsd !== null && (
                <p className="text-[0.6875rem] text-faint">
                    {t('message.cost', {
                        cost: formatCost(message.costUsd),
                        count: message.turns ?? 0,
                    })}
                </p>
            )}
        </div>
    );
});
