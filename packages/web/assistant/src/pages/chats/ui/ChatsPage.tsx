import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { AgentChatStatus, type AgentChatSummary } from '@landed/contracts';
import {
    Button,
    Input,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
    Table,
    TableBody,
    TableCaption,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    TableRowLink,
} from '@landed/design-system';
import { projectQueries } from '@landed/web-projects';
import { COMMON_NAMESPACE, LoadFailed, useApiClient, useDocumentTitle } from '@landed/web-shell';
import { MessagesSquare, Plus, Search } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    AgentChatStatusBadge,
    AgentChip,
    ProjectChip,
    agentChatQueries,
    chatTimeAgo,
    plainText,
} from '../../../entities/agent-chat';
import { formatCost } from '../../../entities/chat';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';

const ALL = 'all';
/** The Project filter's choice for chats without a project. */
const NONE = 'none';
/** The Agent filter's key of the built-in General agent. */
const GENERAL = 'general';

export interface ChatsPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
}

const agentKeyOf = (chat: AgentChatSummary): string => chat.agent.id ?? GENERAL;

/** Whether an ISO time falls in the current calendar month. */
const thisMonth = (iso: string, now = new Date()): boolean => {
    const date = new Date(iso);
    return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
};

/**
 * `/chats`: the `h1` "Chats", what a chat is and "New chat"; a search of titles and last
 * messages, Agent, Project and Status filters, the count and this month's cost; then a row per
 * chat — its title (the link to it) and last message, agent, project, when it was last used,
 * its status and what it cost. Titled "Chats – Landed".
 */
export function ChatsPage({ workspaceId }: ChatsPageProps) {
    const { t, i18n } = useTranslation(ASSISTANT_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    useDocumentTitle(t('chats.title'));
    const api = useApiClient();
    const searchId = useId();
    const agentLabelId = useId();
    const projectLabelId = useId();
    const statusLabelId = useId();
    const [query, setQuery] = useState('');
    const [agent, setAgent] = useState(ALL);
    const [project, setProject] = useState(ALL);
    const [status, setStatus] = useState(ALL);
    const chats = useQuery(agentChatQueries.list(api, workspaceId));
    const projects = useQuery(projectQueries.list(api, workspaceId));
    const projectName = (id: string | null) =>
        id === null ? null : (projects.data?.projects.find((one) => one.id === id)?.name ?? '…');
    const all = chats.data?.chats;
    const agents = [
        ...new Map((all ?? []).map((chat) => [agentKeyOf(chat), chat.agent])).entries(),
    ];
    const needle = query.trim().toLowerCase();
    const shown = (all ?? []).filter(
        (chat) =>
            (agent === ALL || agentKeyOf(chat) === agent) &&
            (project === ALL || (chat.projectId ?? NONE) === project) &&
            (status === ALL || chat.status === status) &&
            (needle === '' ||
                chat.title.toLowerCase().includes(needle) ||
                (chat.lastMessage?.text.toLowerCase().includes(needle) ?? false)),
    );
    const monthCost = (all ?? [])
        .filter((chat) => thisMonth(chat.updatedAt))
        .reduce((sum, chat) => sum + chat.costUsd, 0);

    let content;
    if (all) {
        content =
            all.length === 0 ? (
                <div className="flex flex-col items-center gap-3 rounded-panel border border-dashed border-line-3 px-6 py-14 text-center">
                    <MessagesSquare aria-hidden="true" className="size-8 text-muted-foreground" />
                    <p className="text-h2">{t('chats.empty.heading')}</p>
                    <p className="max-w-110 text-muted-foreground">{t('chats.empty.text')}</p>
                    <Button asChild size="lg">
                        <Link to="/chats/new">{t('chats.new')}</Link>
                    </Button>
                </div>
            ) : shown.length === 0 ? (
                <p className="rounded-panel border border-dashed border-line-3 px-6 py-10 text-center text-muted-foreground">
                    {t('chats.noneHere')}
                </p>
            ) : (
                <Table>
                    <TableCaption hidden>{t('chats.caption')}</TableCaption>
                    <TableHeader>
                        <TableRow>
                            <TableHead className="w-[38%]">{t('chats.col.chat')}</TableHead>
                            <TableHead>{t('chats.col.agent')}</TableHead>
                            <TableHead>{t('chats.col.project')}</TableHead>
                            <TableHead>{t('chats.col.updated')}</TableHead>
                            <TableHead>{t('chats.col.status')}</TableHead>
                            <TableHead className="text-end">{t('chats.col.cost')}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {shown.map((chat) => (
                            <ChatRow
                                key={chat.id}
                                chat={chat}
                                projectName={projectName(chat.projectId)}
                                locale={i18n.language}
                            />
                        ))}
                    </TableBody>
                </Table>
            );
    } else if (chats.isError) {
        content = <LoadFailed onRetry={() => void chats.refetch()} />;
    } else {
        content = (
            <div aria-busy="true" className="flex flex-col gap-2">
                <p className="sr-only">{tCommon('pending')}</p>
                <span aria-hidden="true" className="m-skel h-14 rounded-box" />
                <span aria-hidden="true" className="m-skel h-14 rounded-box" />
                <span aria-hidden="true" className="m-skel h-14 rounded-box" />
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex max-w-[44rem] min-w-0 flex-col gap-1">
                    <h1 className="text-h1 tracking-[-0.015em]">{t('chats.heading')}</h1>
                    <p className="text-muted-foreground">{t('chats.intro')}</p>
                </div>
                <Button asChild>
                    <Link to="/chats/new">
                        <Plus aria-hidden="true" strokeWidth={2.2} className="size-3.5!" />
                        {t('chats.new')}
                    </Link>
                </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative min-w-56 flex-1 sm:max-w-80">
                    <label htmlFor={searchId} className="sr-only">
                        {t('chats.search')}
                    </label>
                    <Search
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                        id={searchId}
                        type="search"
                        value={query}
                        placeholder={t('chats.search')}
                        autoComplete="off"
                        className="ps-8"
                        onChange={(event) => setQuery(event.target.value)}
                    />
                </div>
                <Select value={agent} onValueChange={setAgent}>
                    <SelectTrigger aria-labelledby={agentLabelId} className="w-auto gap-1.5">
                        <span id={agentLabelId} className="text-muted-foreground">
                            {t('chats.agentFilter')}
                        </span>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value={ALL}>{t('chats.all')}</SelectItem>
                        {agents.map(([key, one]) => (
                            <SelectItem key={key} value={key}>
                                {one.name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <Select value={project} onValueChange={setProject}>
                    <SelectTrigger aria-labelledby={projectLabelId} className="w-auto gap-1.5">
                        <span id={projectLabelId} className="text-muted-foreground">
                            {t('chats.projectFilter')}
                        </span>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value={ALL}>{t('chats.all')}</SelectItem>
                        {(projects.data?.projects ?? []).map((one) => (
                            <SelectItem key={one.id} value={one.id}>
                                {one.name}
                            </SelectItem>
                        ))}
                        <SelectItem value={NONE}>{t('chats.noProject')}</SelectItem>
                    </SelectContent>
                </Select>
                <Select value={status} onValueChange={setStatus}>
                    <SelectTrigger aria-labelledby={statusLabelId} className="w-auto gap-1.5">
                        <span id={statusLabelId} className="text-muted-foreground">
                            {t('chats.statusFilter')}
                        </span>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value={ALL}>{t('chats.all')}</SelectItem>
                        {AgentChatStatus.options.map((one) => (
                            <SelectItem key={one} value={one}>
                                {t(`chats.status.${one}`)}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                {all && (
                    <p role="status" className="ms-auto text-small text-muted-foreground">
                        {t('chats.count', { count: all.length, cost: formatCost(monthCost) })}
                    </p>
                )}
            </div>
            {content}
            <p className="text-small text-muted-foreground">{t('chats.footnote')}</p>
        </div>
    );
}

function ChatRow({
    chat,
    projectName,
    locale,
}: {
    readonly chat: AgentChatSummary;
    readonly projectName: string | null;
    readonly locale: string;
}) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const last = chat.lastMessage;
    return (
        <TableRow>
            <TableCell>
                <div className="grid min-w-0 gap-0.5">
                    <TableRowLink asChild>
                        <Link
                            to="/chats/$chatId"
                            params={{ chatId: chat.id }}
                            className="font-semibold [overflow-wrap:anywhere]"
                        >
                            {chat.title}
                        </Link>
                    </TableRowLink>
                    <p className="truncate text-small text-text-2">
                        {last === null ? (
                            t('chats.noMessage')
                        ) : (
                            <>
                                <span className="font-semibold text-foreground">
                                    {last.role === 'user' ? t('chats.you') : chat.agent.name}:
                                </span>{' '}
                                {plainText(last.text)}
                            </>
                        )}
                    </p>
                </div>
            </TableCell>
            <TableCell label={t('chats.col.agent')}>
                <AgentChip agent={chat.agent} />
            </TableCell>
            <TableCell label={t('chats.col.project')}>
                {projectName === null ? (
                    <span className="text-muted-foreground">{t('chats.noProject')}</span>
                ) : (
                    <ProjectChip name={projectName} />
                )}
            </TableCell>
            <TableCell label={t('chats.col.updated')}>
                <span className="whitespace-nowrap text-text-2">
                    {chatTimeAgo(chat.updatedAt, locale)}
                </span>
            </TableCell>
            <TableCell label={t('chats.col.status')}>
                <AgentChatStatusBadge status={chat.status} ticket={chat.ticket} />
            </TableCell>
            <TableCell label={t('chats.col.cost')} className="text-end tabular-nums text-text-2">
                {formatCost(chat.costUsd)}
            </TableCell>
        </TableRow>
    );
}
