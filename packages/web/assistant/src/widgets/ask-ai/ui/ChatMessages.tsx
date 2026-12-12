import {
    isChatMessageOver,
    type ChatMessage,
    type ChatSuggestion,
    type Role,
} from '@landed/contracts';
import { Progress, Spinner } from '@landed/design-system';
import { TranslatedMarkdown } from '@landed/web-shell';
import { Link } from '@tanstack/react-router';
import { AtSign, RotateCcw, ScrollText, Sparkles } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { formatCost } from '../../../entities/chat';
import { SuggestionCard, chainOf } from '../../../features/apply-suggestion';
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
 * The conversation: the person's messages and Claude's answers, the answer being written
 * growing as it streams. It is a log: a screen reader reads each answer once it is complete
 * (busy while it streams). It keeps to the latest message while the person reads there.
 */
export function ChatMessages({ workspaceId, conversationId, messages, role }: ChatMessagesProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const list = useRef<HTMLDivElement>(null);
    const atEnd = useRef(true);
    const last = messages.at(-1);
    const running = last !== undefined && !isChatMessageOver(last.state);

    useEffect(() => {
        const element = list.current;
        if (element !== null && atEnd.current) element.scrollTop = element.scrollHeight;
    }, [messages]);

    return (
        <div
            ref={list}
            role="log"
            aria-label={t('panel.messages')}
            aria-busy={running}
            onScroll={(event) => {
                const element = event.currentTarget;
                atEnd.current =
                    element.scrollHeight - element.scrollTop - element.clientHeight < NEAR_END;
            }}
            className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4"
        >
            {messages.map((message) =>
                message.role === 'user' ? (
                    <PersonMessage key={message.id} message={message} />
                ) : (
                    <AnswerMessage
                        key={message.id}
                        workspaceId={workspaceId}
                        conversationId={conversationId}
                        message={message}
                        role={role}
                    />
                ),
            )}
        </div>
    );
}

function PersonMessage({ message }: { readonly message: ChatMessage }) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    return (
        <div className="ms-8 grid justify-items-end gap-1">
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
}

function AnswerMessage({
    workspaceId,
    conversationId,
    message,
    role,
}: {
    readonly workspaceId: string;
    readonly conversationId: string;
    readonly message: ChatMessage;
    readonly role: Role | undefined;
}) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const over = isChatMessageOver(message.state);
    return (
        <div className="grid min-w-0 gap-2">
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
                <TranslatedMarkdown
                    compact
                    className="min-w-0 text-body"
                    renderLink={renderRunLink}
                >
                    {message.text}
                </TranslatedMarkdown>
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
                <Suggestions
                    workspaceId={workspaceId}
                    conversationId={conversationId}
                    suggestions={message.suggestions}
                    role={role}
                />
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
}

/**
 * An answer's suggestions. When some depend on others (a chain), they are numbered and a bar
 * says how many are applied.
 */
function Suggestions({
    workspaceId,
    conversationId,
    suggestions,
    role,
}: {
    readonly workspaceId: string;
    readonly conversationId: string;
    readonly suggestions: readonly ChatSuggestion[];
    readonly role: Role | undefined;
}) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const chain = chainOf(suggestions);
    const cards = suggestions.map((suggestion) => (
        <SuggestionCard
            key={suggestion.id}
            workspaceId={workspaceId}
            conversationId={conversationId}
            suggestion={suggestion}
            role={role}
            step={chain.steps.get(suggestion.id)}
        />
    ));
    if (!chain.isChain) return <div className="grid gap-2">{cards}</div>;
    return (
        <section aria-label={t('chain.label')} className="grid gap-2">
            <Progress
                tone={chain.applied === chain.total ? 'ok' : 'default'}
                label={t('chain.label')}
                valueText={t('chain.progress', { applied: chain.applied, total: chain.total })}
                value={chain.applied}
                max={chain.total}
            />
            <ol className="grid gap-2">
                {cards.map((card) => (
                    <li key={card.key}>{card}</li>
                ))}
            </ol>
        </section>
    );
}
