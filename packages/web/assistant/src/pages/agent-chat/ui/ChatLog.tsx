import { isChatMessageOver, type AgentChat, type ChatMessage } from '@landed/contracts';
import {
    Badge,
    CopyButton,
    Spinner,
    enter,
    useAppeared,
    useArrivals,
    useReducedMotion,
} from '@landed/design-system';
import { TranslatedMarkdown } from '@landed/web-shell';
import { Link } from '@tanstack/react-router';
import {
    Bot,
    BookmarkPlus,
    Brain,
    ChevronRight,
    FileText,
    Globe,
    RotateCcw,
    Search,
    SquarePen,
    Terminal,
    Ticket,
    TriangleAlert,
    Wrench,
    type LucideIcon,
} from 'lucide-react';
import { memo, startTransition, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clockTime } from '../../../entities/agent-chat';
import { formatCost } from '../../../entities/chat';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { commonFolder, hostsOf, secondsOf, stepGroupsOf, type StepGroup } from '../lib/step-groups';
import { QuestionCard } from './QuestionCard';

/** How close to the end of the list counts as "reading the latest", in CSS px. */
const NEAR_END = 80;

/**
 * The latest messages always lay out; older ones skip layout and paint while off screen
 * (`content-visibility: auto`), so a long chat stays light to type in.
 */
const ALWAYS_LAID_OUT = 4;
const OFFSCREEN_SKIP = '[content-visibility:auto] [contain-intrinsic-size:auto_320px]';

/**
 * A long chat opens with its latest messages and adds the older ones above them in steps,
 * as transitions after the first paint: drawing hundreds of answers (their Markdown above all)
 * at once held the page for a second or more.
 */
const FIRST_DRAWN = 16;
const DRAWN_PER_STEP = 24;

const STEP_ICON: Record<StepGroup['kind'], LucideIcon> = {
    read: FileText,
    search: Search,
    webSearch: Globe,
    webFetch: Globe,
    memoryRead: Brain,
    memorySearch: Brain,
    memorySave: Brain,
    edit: SquarePen,
    command: Terminal,
    tool: Wrench,
    warning: TriangleAlert,
};

/** What an answer offers below it, filled by the page. */
export interface AnswerActions {
    readonly onSaveAsMemory?: (message: ChatMessage) => void;
    readonly onTurnIntoTicket?: (message: ChatMessage) => void;
}

export interface ChatLogProps extends AnswerActions {
    readonly chat: AgentChat;
    readonly onAnswer: (questionId: string, text: string) => void;
    readonly answering: boolean;
    readonly onOther: () => void;
}

/**
 * The conversation: the person's messages and the agent's answers, each answer with the steps
 * it took (folded), its Markdown, the question it asked and its actions. A log: a screen reader
 * reads each answer once it is complete. It keeps to the latest message while the person reads
 * there.
 */
export function ChatLog({ chat, onAnswer, answering, onOther, ...actions }: ChatLogProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    // The page passes new callbacks on every render (each poll, each keystroke): stable ones
    // here keep the messages that did not change from rendering (and parsing Markdown) again.
    const latest = useRef({ onAnswer, onOther, ...actions });
    latest.current = { onAnswer, onOther, ...actions };
    const stableAnswer = useCallback(
        (questionId: string, text: string) => latest.current.onAnswer(questionId, text),
        [],
    );
    const stableOther = useCallback(() => latest.current.onOther(), []);
    const stableSave = useCallback(
        (message: ChatMessage) => latest.current.onSaveAsMemory?.(message),
        [],
    );
    const stableTicket = useCallback(
        (message: ChatMessage) => latest.current.onTurnIntoTicket?.(message),
        [],
    );
    const waiting = chat.status === 'waiting';
    const agentName = chat.agent.name;
    const firstLaidOut = chat.messages.length - ALWAYS_LAID_OUT;
    const list = useRef<HTMLDivElement>(null);
    const atEnd = useRef(true);
    const lastTop = useRef(0);
    const running = chat.status === 'answering';
    // Messages that arrive while the chat is open slide in; the ones it opened with, and the
    // older ones drawn in steps above them, do not.
    const isNew = useArrivals(
        chat.messages.map(({ id }) => id),
        { scope: chat.id },
    );
    const reducedMotion = useReducedMotion();
    const smooth = useRef(!reducedMotion);
    smooth.current = !reducedMotion;
    // The index of the first message drawn; the ones before it are added step by step.
    const [drawnFrom, setDrawnFrom] = useState(() =>
        Math.max(0, chat.messages.length - FIRST_DRAWN),
    );
    useEffect(() => {
        if (drawnFrom === 0) return;
        const timer = window.setTimeout(() =>
            startTransition(() => setDrawnFrom((from) => Math.max(0, from - DRAWN_PER_STEP))),
        );
        return () => window.clearTimeout(timer);
    }, [drawnFrom]);

    // Keeps to the latest message while the person reads there, also when an answer grows or
    // a table lays out.
    useEffect(() => {
        const element = list.current;
        const content = element?.firstElementChild;
        if (!element || !content) return;
        // The first time, and when the end is far (older messages drawn in), it jumps; a
        // message or a few lines of an answer arriving glide into view.
        let first = true;
        const follow = () => {
            if (!atEnd.current) return;
            const gap = element.scrollHeight - element.clientHeight - element.scrollTop;
            if (gap <= 1) return;
            if (first || !smooth.current || gap > element.clientHeight) {
                element.scrollTop = element.scrollHeight;
            } else {
                element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' });
            }
        };
        follow();
        first = false;
        const observer = new ResizeObserver(follow);
        observer.observe(content);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    return (
        <div
            ref={list}
            role="log"
            aria-label={t('chats.chat.messages')}
            // Busy too while older messages are added, so they are not read out as new.
            aria-busy={running || drawnFrom > 0}
            onScroll={(event) => {
                const element = event.currentTarget;
                const near =
                    element.scrollHeight - element.scrollTop - element.clientHeight < NEAR_END;
                // Moving down (a glide to the end included) never stops the following; the
                // reader scrolling up away from the end does.
                if (near || element.scrollTop < lastTop.current) atEnd.current = near;
                lastTop.current = element.scrollTop;
            }}
            className="relative min-h-0 flex-1 overflow-y-auto px-6 py-6 lg:px-8"
        >
            <div className="flex flex-col gap-6">
                {chat.messages.map((message, index) =>
                    index < drawnFrom ? null : message.role === 'user' ? (
                        <PersonMessage
                            key={message.id}
                            message={message}
                            skipOffscreen={index < firstLaidOut}
                            entering={isNew(message.id)}
                        />
                    ) : (
                        <AgentAnswer
                            key={message.id}
                            agent={agentName}
                            waiting={waiting}
                            message={message}
                            onAnswer={stableAnswer}
                            answering={answering}
                            onOther={stableOther}
                            onSaveAsMemory={actions.onSaveAsMemory ? stableSave : undefined}
                            onTurnIntoTicket={actions.onTurnIntoTicket ? stableTicket : undefined}
                            skipOffscreen={index < firstLaidOut}
                            entering={isNew(message.id)}
                        />
                    ),
                )}
            </div>
        </div>
    );
}

const PersonMessage = memo(function PersonMessage({
    message,
    skipOffscreen,
    entering,
}: {
    readonly message: ChatMessage;
    readonly skipOffscreen: boolean;
    readonly entering: boolean;
}) {
    const { t, i18n } = useTranslation(ASSISTANT_NAMESPACE);
    return (
        <div
            {...enter(entering && !skipOffscreen)}
            className={`ms-12 grid justify-items-end gap-1 ${skipOffscreen ? OFFSCREEN_SKIP : ''}`}
        >
            <h3 className="sr-only">{t('chats.chat.you')}</h3>
            <p className="max-w-[40rem] rounded-panel bg-muted-bg px-3.5 py-2.5 text-body whitespace-pre-wrap [overflow-wrap:anywhere]">
                {message.text}
            </p>
            <p className="text-[0.75rem] text-muted-foreground">
                {t('chats.chat.youAt', { time: clockTime(message.createdAt, i18n.language) })}
            </p>
        </div>
    );
});

const AgentAnswer = memo(function AgentAnswer({
    agent,
    waiting,
    skipOffscreen,
    entering,
    message,
    onAnswer,
    answering,
    onOther,
    onSaveAsMemory,
    onTurnIntoTicket,
}: AnswerActions & {
    readonly agent: string;
    readonly waiting: boolean;
    readonly skipOffscreen: boolean;
    readonly entering: boolean;
    readonly message: ChatMessage;
    readonly onAnswer: (questionId: string, text: string) => void;
    readonly answering: boolean;
    readonly onOther: () => void;
}) {
    const { t, i18n } = useTranslation(ASSISTANT_NAMESPACE);
    const over = isChatMessageOver(message.state);
    const saved = message.steps.filter((step) => step.kind === 'memorySave');
    const warnings = message.steps.filter((step) => step.kind === 'warning');
    const question = message.question;
    const open = question !== null && question.answer === null && waiting;
    // What appears inside an answer already on screen fades in: its first words, the question
    // it asks, its actions once it is over.
    const textAppeared = useAppeared(message.text !== '');
    const openAppeared = useAppeared(open);
    const actionsAppeared = useAppeared(over && message.text !== '');
    return (
        <article
            {...enter(entering && !skipOffscreen)}
            className={`grid min-w-0 grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3 gap-y-2 ${skipOffscreen ? OFFSCREEN_SKIP : ''}`}
        >
            <span
                aria-hidden="true"
                className="grid size-7 place-items-center rounded-ctl bg-info-bg text-info-text"
            >
                <Bot className="size-3.5" />
            </span>
            <h3 className="flex items-baseline gap-2 self-center">
                <span className="font-semibold">{agent}</span>
                <span className="text-[0.75rem] font-normal text-muted-foreground">
                    {clockTime(message.createdAt, i18n.language)} ·{' '}
                    {t(`chats.model.${message.model}`)}
                </span>
            </h3>
            <div className="col-start-2 grid min-w-0 gap-3">
                {message.newSession && (
                    <p className="inline-flex items-center gap-1.5 text-small text-warn-text">
                        <RotateCcw aria-hidden="true" className="size-3" />
                        {t('chats.chat.newSession')}
                    </p>
                )}
                {warnings.map((step) => (
                    <p
                        key={`${step.at}-${step.label}`}
                        className="flex items-start gap-2 rounded-ctl bg-warn-bg px-3 py-2 text-small text-warn-text"
                    >
                        <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                        <span>
                            <span className="sr-only">{t('chats.chat.warning')} </span>
                            {step.label}
                        </span>
                    </p>
                ))}
                <StepsBlock message={message} />
                {question !== null && question.answer !== null && (
                    <p className="border-s-2 border-line-2 ps-3 text-small text-text-2">
                        {t('chats.chat.question.answered', { agent, question: question.text })}
                        <br />
                        <span className="font-semibold text-foreground">
                            {t('chats.chat.question.yourAnswer', { answer: question.answer })}
                        </span>
                    </p>
                )}
                {message.text !== '' && (
                    <div className="min-w-0" {...enter(textAppeared)}>
                        <TranslatedMarkdown className="min-w-0 text-body">
                            {message.text}
                        </TranslatedMarkdown>
                    </div>
                )}
                {open && (
                    <div className="min-w-0" {...enter(openAppeared)}>
                        <QuestionCard
                            agent={agent}
                            question={question}
                            pending={answering}
                            onAnswer={(text) => onAnswer(question.id, text)}
                            onOther={onOther}
                        />
                    </div>
                )}
                {!over && !open && (
                    <p className="flex items-center gap-2 text-small text-muted-foreground">
                        <Spinner className="size-3.5" />
                        {message.state === 'queued'
                            ? t('chats.chat.queued')
                            : (message.statusLine ?? t('chats.chat.thinking'))}
                    </p>
                )}
                {saved.map((step) => (
                    <p
                        key={`${step.at}-${step.label}`}
                        className="flex flex-wrap items-center gap-2 rounded-ctl bg-muted-bg px-3 py-2 text-small text-text-2"
                    >
                        <BookmarkPlus aria-hidden="true" className="size-3.5" />
                        {t(
                            step.draft === false
                                ? 'chats.chat.savedMemory'
                                : 'chats.chat.savedMemoryDraft',
                            {
                                agent,
                                name: step.label,
                            },
                        )}
                        {step.draft !== false && (
                            <Badge variant="warn">{t('chats.chat.draft')}</Badge>
                        )}
                        {step.draft !== false && (
                            <Link to="/memory" className="text-link underline underline-offset-3">
                                {t('chats.chat.review')}
                            </Link>
                        )}
                    </p>
                ))}
                {message.state === 'failed' && (
                    <p
                        role="alert"
                        className="rounded-sm bg-err-bg px-3 py-2 text-small text-err-text"
                    >
                        {message.error ?? t('chats.chat.failed')}
                    </p>
                )}
                {message.state === 'stopped' && (
                    <p className="text-small text-muted-foreground italic">
                        {t('chats.chat.stopped')}
                    </p>
                )}
                {over && message.state !== 'failed' && message.text !== '' && (
                    <div className="flex flex-wrap items-center gap-1" {...enter(actionsAppeared)}>
                        <CopyButton
                            text={message.text}
                            label={t('chats.chat.copy')}
                            copiedLabel={t('chats.chat.copied')}
                        />
                        {onSaveAsMemory && (
                            <button
                                type="button"
                                className="inline-flex min-h-8 items-center gap-1.5 rounded-ctl px-2 text-small text-text-2 hover:bg-muted-bg hover:text-foreground"
                                onClick={() => onSaveAsMemory(message)}
                            >
                                <Brain aria-hidden="true" className="size-3.5" />
                                {t('chats.chat.saveAsMemory')}
                            </button>
                        )}
                        {onTurnIntoTicket && (
                            <button
                                type="button"
                                className="inline-flex min-h-8 items-center gap-1.5 rounded-ctl px-2 text-small text-text-2 hover:bg-muted-bg hover:text-foreground"
                                onClick={() => onTurnIntoTicket(message)}
                            >
                                <Ticket aria-hidden="true" className="size-3.5" />
                                {t('chats.chat.turnIntoTicket')}
                            </button>
                        )}
                        {message.costUsd !== null && (
                            <span
                                className="ms-auto text-small tabular-nums text-muted-foreground"
                                title={t('chats.chat.answerCost', {
                                    cost: formatCost(message.costUsd),
                                })}
                            >
                                <span className="sr-only">
                                    {t('chats.chat.answerCost', {
                                        cost: formatCost(message.costUsd),
                                    })}
                                </span>
                                <span aria-hidden="true">{formatCost(message.costUsd)}</span>
                            </span>
                        )}
                    </div>
                )}
            </div>
        </article>
    );
});

/** "3 steps · 48 s", then a row per run of steps of one kind, each unfolding to its items. */
function StepsBlock({ message }: { readonly message: ChatMessage }) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const groups = stepGroupsOf(message.steps);
    // A step taken while the answer is on screen slides in under the ones before it.
    const isNew = useArrivals(groups.map((group, index) => `${group.kind}-${index}`));
    const appeared = useAppeared(groups.length > 0);
    if (groups.length === 0) return null;
    const seconds = secondsOf(message.createdAt, message.finishedAt);
    return (
        <div
            className="overflow-hidden rounded-panel border border-line-2 text-small"
            {...enter(appeared)}
        >
            <p className="border-b border-line bg-muted-bg/60 px-3 py-1.5 text-muted-foreground">
                {t('chats.chat.steps', { count: groups.length })}
                {seconds !== null && ` · ${t('chats.chat.seconds', { count: seconds })}`}
            </p>
            <ul className="divide-y divide-line">
                {groups.map((group, index) => (
                    <StepRow
                        key={`${group.kind}-${index}`}
                        group={group}
                        entering={isNew(`${group.kind}-${index}`)}
                    />
                ))}
            </ul>
        </div>
    );
}

function StepRow({ group, entering }: { readonly group: StepGroup; readonly entering: boolean }) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const [open, setOpen] = useState(false);
    const listId = useId();
    const Icon = STEP_ICON[group.kind];
    const count = group.labels.length;
    const label = group.labels[0] ?? '';
    const folder = commonFolder(group.labels);
    const web = group.kind === 'webSearch' || group.kind === 'webFetch';
    const aside = web
        ? hostsOf(group.labels).join(', ')
        : count === 1 && group.kind.startsWith('memory')
          ? group.tool.replace(/^mcp__\w+__/, '')
          : '';
    const text = t(`chats.chat.step.${group.kind}`, { count, label, folder });
    const foldable = count > 1;
    const body = (
        <>
            <ChevronRight
                aria-hidden="true"
                className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-90' : ''} ${foldable ? '' : 'invisible'}`}
            />
            <Icon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-start">{text}</span>
            {aside !== '' && (
                <span className="max-w-[45%] shrink-0 truncate text-muted-foreground">{aside}</span>
            )}
        </>
    );
    return (
        <li {...enter(entering)}>
            {foldable ? (
                <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={listId}
                    className="flex min-h-8 w-full items-center gap-2 px-3 py-1.5 hover:bg-muted-bg/60"
                    onClick={() => setOpen((now) => !now)}
                >
                    {body}
                </button>
            ) : (
                <div className="flex min-h-8 items-center gap-2 px-3 py-1.5">{body}</div>
            )}
            {foldable && (
                <ul
                    id={listId}
                    hidden={!open}
                    className="grid gap-1 px-10 pb-2 font-mono text-mono-sm text-text-2"
                >
                    {group.labels.map((one, index) => (
                        <li key={`${one}-${index}`} className="[overflow-wrap:anywhere]">
                            {one}
                        </li>
                    ))}
                </ul>
            )}
        </li>
    );
}
