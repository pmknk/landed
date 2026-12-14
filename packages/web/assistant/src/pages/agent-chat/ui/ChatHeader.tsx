import { MAX_CHAT_TITLE_LENGTH, type AgentChat, type WorkerSummary } from '@landed/contracts';
import {
    Button,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
    Input,
} from '@landed/design-system';
import { allowedToolCount, useWorkspaceMcpServers } from '@landed/web-library';
import { isOnline } from '@landed/web-workers';
import { Link } from '@tanstack/react-router';
import {
    CircleDollarSign,
    Ellipsis,
    MessagesSquare,
    Pencil,
    Plug,
    Ticket,
    Trash2,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AgentChatStatusBadge, AgentChip, ProjectChip } from '../../../entities/agent-chat';
import { formatCost } from '../../../entities/chat';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';

export interface ChatHeaderProps {
    readonly chat: AgentChat;
    readonly projectName: string | null;
    readonly worker: WorkerSummary | undefined;
    readonly renaming: boolean;
    readonly onRename: (title: string) => Promise<boolean>;
    readonly onTurnIntoTicket?: () => void;
    readonly onSpendLimit: () => void;
    readonly onDelete: () => void;
}

/**
 * The chat's header: its title (Rename edits it in place), the agent, project, worker, cost so
 * far and status; "Turn into ticket" and the ⋯ menu (Turn into ticket…, Rename, Spend limit…,
 * Delete chat).
 */
export function ChatHeader({
    chat,
    projectName,
    worker,
    renaming,
    onRename,
    onTurnIntoTicket,
    onSpendLimit,
    onDelete,
}: ChatHeaderProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const inputId = useId();
    const [editing, setEditing] = useState(false);
    const [title, setTitle] = useState(chat.title);
    const input = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (editing) input.current?.select();
    }, [editing]);

    const startEditing = () => {
        setTitle(chat.title);
        setEditing(true);
    };
    const save = async () => {
        const next = title.trim();
        if (next === '' || next === chat.title) {
            setEditing(false);
            return;
        }
        if (await onRename(next)) setEditing(false);
    };

    return (
        <header className="flex flex-wrap items-start gap-3 border-b border-line px-6 py-4 lg:px-8">
            <span
                aria-hidden="true"
                className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-ctl bg-info-bg text-info-text"
            >
                <MessagesSquare className="size-4" />
            </span>
            <div className="grid min-w-0 flex-1 gap-1.5">
                {editing ? (
                    <form
                        className="flex flex-wrap items-center gap-2"
                        onSubmit={(event) => {
                            event.preventDefault();
                            void save();
                        }}
                    >
                        <label htmlFor={inputId} className="sr-only">
                            {t('chats.chat.renameLabel')}
                        </label>
                        <Input
                            ref={input}
                            id={inputId}
                            value={title}
                            maxLength={MAX_CHAT_TITLE_LENGTH}
                            className="max-w-[32rem] flex-1 text-h2"
                            onChange={(event) => setTitle(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === 'Escape') setEditing(false);
                            }}
                        />
                        <Button type="submit" size="sm" loading={renaming}>
                            {t('chats.chat.save')}
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditing(false)}
                        >
                            {t('chats.chat.cancel')}
                        </Button>
                    </form>
                ) : (
                    <div className="flex min-w-0 items-center gap-1.5">
                        <h1 className="min-w-0 text-h2 font-semibold [overflow-wrap:anywhere]">
                            {chat.title}
                        </h1>
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="size-7 shrink-0 p-0"
                            aria-label={t('chats.chat.rename')}
                            onClick={startEditing}
                        >
                            <Pencil aria-hidden="true" className="size-3.5" />
                        </Button>
                    </div>
                )}
                <div className="flex flex-wrap items-center gap-2 text-small text-text-2">
                    <AgentChip agent={chat.agent} />
                    {projectName !== null && <ProjectChip name={projectName} />}
                    <ChatToolsChip chat={chat} />
                    <span className="inline-flex items-center gap-1.5">
                        <span
                            aria-hidden="true"
                            className={`size-2 rounded-full ${worker && isOnline(worker) ? 'bg-ok' : 'bg-line-3'}`}
                        />
                        <span className="sr-only">{t('chats.context.worker')}: </span>
                        {worker?.name ?? '…'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                        <span className="sr-only">{t('chats.chat.costLabel')}: </span>
                        {formatCost(chat.costUsd)}
                    </span>
                    <AgentChatStatusBadge status={chat.status} ticket={chat.ticket} />
                    {chat.ticket !== null && (
                        <Link
                            to="/projects/$projectId/tickets/$ticketNumber"
                            params={{
                                projectId: chat.ticket.projectId,
                                ticketNumber: String(chat.ticket.number),
                            }}
                            className="text-link underline underline-offset-3"
                        >
                            {t('chats.chat.openTicket', {
                                key: `${chat.ticket.key}-${chat.ticket.number}`,
                            })}
                        </Link>
                    )}
                </div>
            </div>
            <div className="flex items-center gap-2">
                {onTurnIntoTicket && chat.ticket === null && (
                    <Button type="button" variant="secondary" onClick={onTurnIntoTicket}>
                        <Ticket aria-hidden="true" className="size-3.5" />
                        {t('chats.chat.turnIntoTicket')}
                    </Button>
                )}
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            type="button"
                            variant="secondary"
                            className="size-9 p-0"
                            aria-label={t('chats.chat.menu')}
                        >
                            <Ellipsis aria-hidden="true" className="size-4" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        {onTurnIntoTicket && chat.ticket === null && (
                            <DropdownMenuItem onSelect={onTurnIntoTicket}>
                                <Ticket aria-hidden="true" className="size-3.5" />
                                {t('chats.chat.turnIntoTicketMenu')}
                            </DropdownMenuItem>
                        )}
                        <DropdownMenuItem onSelect={startEditing}>
                            <Pencil aria-hidden="true" className="size-3.5" />
                            {t('chats.chat.rename')}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={onSpendLimit}>
                            <CircleDollarSign aria-hidden="true" className="size-3.5" />
                            {t('chats.chat.spendLimit')}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                            <Trash2 aria-hidden="true" className="size-3.5" />
                            {t('chats.chat.delete')}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </header>
    );
}

/**
 * "+N tools": what the chat attaches besides its agent's MCP servers (the tools when known, else
 * the servers); it moves focus to the Context panel's MCP servers. Nothing when none.
 */
function ChatToolsChip({ chat }: { readonly chat: AgentChat }) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const servers = useWorkspaceMcpServers(chat.mcpServers.length > 0);
    if (chat.mcpServers.length === 0) return null;
    const counts = chat.mcpServers.map((attached) =>
        allowedToolCount(
            attached,
            servers.find(({ id }) => id === attached.serverId),
        ),
    );
    const known = counts.every((count) => count !== null);
    const names = chat.mcpServers
        .map(({ serverId }) => servers.find(({ id }) => id === serverId)?.name ?? '…')
        .join(', ');
    return (
        <button
            type="button"
            className="inline-flex items-center gap-1 rounded-sm bg-info-bg px-1.5 py-0.5 text-info-text hover:underline"
            aria-label={t('chats.mcp.headerChipLabel', { names })}
            title={names}
            onClick={() => document.getElementById('chat-mcp-servers')?.focus()}
        >
            <Plug aria-hidden="true" className="size-3" />
            {known
                ? t('chats.mcp.headerChip', {
                      count: counts.reduce<number>((sum, count) => sum + (count ?? 0), 0),
                  })
                : t('chats.mcp.headerChipServers', { count: chat.mcpServers.length })}
        </button>
    );
}
