import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
    GENERAL_CHAT_AGENT,
    MAX_CHAT_SPEND_LIMIT_USD,
    repositoryLabelOf,
    type AgentChat,
    type ChatMessage,
} from '@landed/contracts';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    Button,
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Input,
} from '@landed/design-system';
import { agentQueries, memoryQueries, skillQueries } from '@landed/web-library';
import { projectQueries, repositoryQueries } from '@landed/web-projects';
import {
    ApiError,
    COMMON_NAMESPACE,
    FILLS_FRAME,
    LoadFailed,
    useAnnounce,
    useApiClient,
    useDocumentTitle,
    usePageBreadcrumb,
} from '@landed/web-shell';
import { isOnline, workerQueries } from '@landed/web-workers';
import { WifiOff } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
    agentChatQueries,
    chatFailureOf,
    useAnswerAgentChat,
    useDeleteAgentChat,
    useSendAgentChatMessage,
    useStopAgentChat,
    useUpdateAgentChat,
} from '../../../entities/agent-chat';
import { formatCost } from '../../../entities/chat';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { ChatComposer } from './ChatComposer';
import { ChatHeader } from './ChatHeader';
import { ChatLog } from './ChatLog';
import { ContextPanel } from './ContextPanel';
import { SwitchWorkerDialog } from './SwitchWorkerDialog';

const NOT_FOUND = 404;

/** What the route's "Turn into ticket" dialog gets (web-tickets' New ticket dialog). */
export interface ChatTicketSlotProps {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly chat: AgentChat;
    /** The answer it was asked from; null from the header. */
    readonly message: ChatMessage | null;
}

/** What the route's "Save as memory" dialog gets. */
export interface ChatMemorySlotProps {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly chat: AgentChat;
    readonly message: ChatMessage;
}

export interface AgentChatPageProps {
    readonly workspaceId: string;
    readonly chatId: string;
    /** "Turn into ticket"; not offered without it. */
    readonly renderTicketDialog?: (props: ChatTicketSlotProps) => ReactNode;
    /** "Save as memory" under an answer; not offered without it. */
    readonly renderMemoryDialog?: (props: ChatMemorySlotProps) => ReactNode;
}

/**
 * `/chats/$chatId`: one chat — its header, the conversation with the composer below (Stop
 * while it answers; it answers the agent's open question when one waits), a notice with
 * "Switch worker" while the chat's worker is offline, and the Context panel beside it.
 */
export function AgentChatPage(props: AgentChatPageProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const api = useApiClient();
    const chat = useQuery(agentChatQueries.detail(api, props.workspaceId, props.chatId));
    const title = chat.data?.title;
    useDocumentTitle(title ? t('chats.chat.title', { title }) : t('chats.title'));
    usePageBreadcrumb(
        title
            ? [
                  { label: t('chats.heading'), to: '/chats' },
                  { label: title, to: `/chats/${props.chatId}` },
              ]
            : undefined,
    );
    if (chat.data) return <ChatView {...props} chat={chat.data} />;
    if (chat.error instanceof ApiError && chat.error.status === NOT_FOUND) {
        return (
            <div className="flex flex-col items-start gap-3">
                <h1 className="text-h1">{t('chats.heading')}</h1>
                <p>{t('chats.chat.notFound')}</p>
                <Link to="/chats" className="text-link underline underline-offset-3">
                    {t('chats.chat.back')}
                </Link>
            </div>
        );
    }
    if (chat.isError) return <LoadFailed onRetry={() => void chat.refetch()} />;
    return <Pending />;
}

function Pending() {
    const { t } = useTranslation(COMMON_NAMESPACE);
    return (
        <div aria-busy="true" className="flex flex-col gap-3">
            <p className="sr-only">{t('pending')}</p>
            <span aria-hidden="true" className="m-skel h-12 rounded-box" />
            <span aria-hidden="true" className="m-skel h-40 rounded-box" />
        </div>
    );
}

function ChatView({
    workspaceId,
    chat,
    renderTicketDialog,
    renderMemoryDialog,
}: AgentChatPageProps & { readonly chat: AgentChat }) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const navigate = useNavigate();
    const composerInput = useRef<HTMLTextAreaElement>(null);
    const limitId = useId();
    const projects = useQuery(projectQueries.list(api, workspaceId));
    const repositories = useQuery(repositoryQueries.list(api, workspaceId));
    const workers = useQuery(workerQueries.list(api, workspaceId));
    const memories = useQuery(memoryQueries.list(api, workspaceId));
    const skills = useQuery(skillQueries.list(api, workspaceId));
    const agent = useQuery({
        ...agentQueries.detail(api, workspaceId, chat.agent.id ?? ''),
        enabled: chat.agent.id !== null,
    });
    const send = useSendAgentChatMessage(workspaceId, chat.id);
    const answer = useAnswerAgentChat(workspaceId, chat.id);
    const stop = useStopAgentChat(workspaceId, chat.id);
    const update = useUpdateAgentChat(workspaceId, chat.id);
    const remove = useDeleteAgentChat(workspaceId);

    const [switching, setSwitching] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [limitOpen, setLimitOpen] = useState(false);
    const [limitText, setLimitText] = useState('');
    const [ticketFrom, setTicketFrom] = useState<ChatMessage | null | undefined>(undefined);
    const [memoryFrom, setMemoryFrom] = useState<ChatMessage | null>(null);

    const project = projects.data?.projects.find((one) => one.id === chat.projectId) ?? null;
    const repos = (project?.repositoryIds ?? []).flatMap((id) => {
        const repository = repositories.data?.repositories.find((one) => one.id === id);
        return repository ? [{ key: repository.key, label: repositoryLabelOf(repository) }] : [];
    });
    const allWorkers = workers.data?.workers ?? [];
    const worker = allWorkers.find((one) => one.id === chat.workerId);
    const offline = worker !== undefined && !isOnline(worker);
    const settings = chat.agent.id === null ? GENERAL_CHAT_AGENT : agent.data;
    const last = chat.messages.at(-1);
    const openQuestion =
        chat.status === 'waiting' && last?.question && last.question.answer === null
            ? last.question
            : null;
    const running = chat.status === 'answering';
    const failing = send.isError ? send.error : answer.isError ? answer.error : null;
    const failure = failing === null ? null : chatFailureOf(failing);
    const limitUsd = Number(limitText);
    const limitValid =
        Number.isFinite(limitUsd) && limitUsd >= 0.1 && limitUsd <= MAX_CHAT_SPEND_LIMIT_USD;

    const onSend = async (text: string): Promise<boolean> => {
        answer.reset();
        send.reset();
        try {
            if (openQuestion !== null)
                await answer.mutateAsync({ questionId: openQuestion.id, text });
            else await send.mutateAsync({ text });
            return true;
        } catch {
            return false;
        }
    };

    return (
        <div
            {...FILLS_FRAME}
            className="-m-4 flex min-h-[36rem] flex-col min-[51.25rem]:-mx-8 min-[51.25rem]:-mt-7 min-[51.25rem]:-mb-10 lg:min-h-0 lg:flex-1"
        >
            <ChatHeader
                chat={chat}
                projectName={project?.name ?? (chat.projectId === null ? null : '…')}
                worker={worker}
                renaming={update.isPending}
                onRename={async (title) => {
                    try {
                        await update.mutateAsync({ title });
                        return true;
                    } catch {
                        announce(t('chats.errors.failed'), { snackbar: 'err' });
                        return false;
                    }
                }}
                onTurnIntoTicket={renderTicketDialog ? () => setTicketFrom(null) : undefined}
                onSpendLimit={() => {
                    setLimitText(String(chat.spendLimitUsd));
                    setLimitOpen(true);
                }}
                onDelete={() => setDeleting(true)}
            />
            <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <ChatLog
                        chat={chat}
                        answering={answer.isPending}
                        onAnswer={(questionId, text) => {
                            send.reset();
                            answer.mutate({ questionId, text });
                        }}
                        onOther={() => composerInput.current?.focus()}
                        onSaveAsMemory={renderMemoryDialog ? setMemoryFrom : undefined}
                        onTurnIntoTicket={renderTicketDialog ? setTicketFrom : undefined}
                    />
                    {offline && (
                        <div
                            role="status"
                            className="mx-6 flex flex-wrap items-center gap-3 rounded-panel border border-warn/50 bg-warn-bg/50 px-4 py-2.5 text-small lg:mx-8"
                        >
                            <WifiOff aria-hidden="true" className="size-4 text-warn-text" />
                            <div className="grid min-w-0 flex-1 gap-0.5">
                                <p className="font-semibold">
                                    {t('chats.chat.offline', { worker: worker.name })}
                                </p>
                                <p className="text-text-2">
                                    {t('chats.chat.offlineText', { worker: worker.name })}
                                </p>
                            </div>
                            <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                onClick={() => setSwitching(true)}
                            >
                                {t('chats.chat.switchWorker')}
                            </Button>
                        </div>
                    )}
                    <ChatComposer
                        agent={chat.agent.name}
                        answersQuestion={openQuestion !== null}
                        running={running}
                        pending={send.isPending || answer.isPending}
                        stopping={stop.isPending}
                        disabled={offline}
                        onSend={onSend}
                        onStop={() => stop.mutate()}
                        error={failure === null ? null : t(`chats.errors.${failure}`)}
                        inputRef={composerInput}
                    />
                </div>
                <ContextPanel
                    workspaceId={workspaceId}
                    chat={chat}
                    agent={settings}
                    projectName={project?.name ?? null}
                    repos={repos}
                    memories={memories.data?.memories ?? []}
                    skills={skills.data?.skills ?? []}
                    worker={worker}
                    pinning={update.isPending}
                    onPinnedChange={(memoryIds) =>
                        update.mutate(
                            { memoryIds },
                            {
                                onError: () =>
                                    announce(t('chats.errors.failed'), { snackbar: 'err' }),
                            },
                        )
                    }
                />
            </div>
            <SwitchWorkerDialog
                key={switching ? 'open' : 'closed'}
                open={switching}
                onOpenChange={(open) => {
                    setSwitching(open);
                    update.reset();
                }}
                currentWorkerId={chat.workerId}
                fits={(candidate) =>
                    (project?.repositoryIds ?? []).every((id) =>
                        repositories.data?.repositories
                            .find((one) => one.id === id)
                            ?.locations.some((location) => location.workerId === candidate.id),
                    )
                }
                workers={allWorkers}
                pending={update.isPending}
                error={update.isError ? t(`chats.errors.${chatFailureOf(update.error)}`) : null}
                onSwitch={(workerId) =>
                    update.mutate(
                        { workerId },
                        {
                            onSuccess: () => {
                                setSwitching(false);
                                send.reset();
                                const name =
                                    allWorkers.find((one) => one.id === workerId)?.name ?? '';
                                announce(t('chats.chat.switched', { worker: name }), {
                                    snackbar: 'ok',
                                });
                            },
                        },
                    )
                }
            />
            <Dialog open={limitOpen} onOpenChange={setLimitOpen}>
                <DialogContent closeLabel={t('chats.chat.cancel')} className="max-w-[26rem]">
                    <form
                        className="contents"
                        onSubmit={(event) => {
                            event.preventDefault();
                            if (!limitValid) return;
                            update.mutate(
                                { spendLimitUsd: Math.round(limitUsd * 100) / 100 },
                                {
                                    onSuccess: () => {
                                        setLimitOpen(false);
                                        send.reset();
                                    },
                                    onError: () =>
                                        announce(t('chats.errors.failed'), { snackbar: 'err' }),
                                },
                            );
                        }}
                    >
                        <DialogHeader>
                            <DialogTitle>{t('chats.chat.spendLimitTitle')}</DialogTitle>
                            <DialogDescription>
                                {t('chats.chat.spendLimitText', { cost: formatCost(chat.costUsd) })}
                            </DialogDescription>
                        </DialogHeader>
                        <DialogBody className="grid gap-1.5">
                            <label htmlFor={limitId} className="text-small font-semibold">
                                {t('chats.newChat.spendLimit')}
                            </label>
                            <Input
                                id={limitId}
                                inputMode="decimal"
                                value={limitText}
                                aria-invalid={!limitValid}
                                onChange={(event) => setLimitText(event.target.value)}
                            />
                        </DialogBody>
                        <DialogFooter>
                            <Button
                                type="button"
                                variant="secondary"
                                onClick={() => setLimitOpen(false)}
                            >
                                {t('chats.chat.cancel')}
                            </Button>
                            <Button type="submit" disabled={!limitValid} loading={update.isPending}>
                                {t('chats.chat.save')}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
            <AlertDialog open={deleting} onOpenChange={setDeleting}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('chats.chat.deleteTitle', { title: chat.title })}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {t('chats.chat.deleteText')}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('chats.chat.cancel')}</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            loading={remove.isPending}
                            onClick={(event) => {
                                event.preventDefault();
                                remove.mutate(chat.id, {
                                    onSuccess: () => {
                                        announce(t('chats.chat.deleted'), { snackbar: 'ok' });
                                        void navigate({ to: '/chats' });
                                    },
                                    onError: () =>
                                        announce(t('chats.errors.failed'), { snackbar: 'err' }),
                                });
                            }}
                        >
                            {t('chats.chat.delete')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
            {renderTicketDialog?.({
                open: ticketFrom !== undefined,
                onOpenChange: (open) => {
                    if (!open) setTicketFrom(undefined);
                },
                chat,
                message: ticketFrom ?? null,
            })}
            {memoryFrom !== null &&
                renderMemoryDialog?.({
                    open: true,
                    onOpenChange: (open) => {
                        if (!open) setMemoryFrom(null);
                    },
                    chat,
                    message: memoryFrom,
                })}
        </div>
    );
}
