import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
    MAX_CHAT_MESSAGE_LENGTH,
    MAX_CHAT_SPEND_LIMIT_USD,
    repositoryLabelOf,
    type Agent,
    type AgentMcpServer,
    type MemoryScope,
    type Project,
    type Repository,
    type Role,
    type WorkerSummary,
} from '@landed/contracts';
import {
    Button,
    fieldFocusRing,
    focusRingField,
    focusRingInside,
    Input,
    Select,
    SelectContent,
    SelectItem,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { agentQueries, MemoryPicker } from '@landed/web-library';
import { projectQueries, repositoryQueries } from '@landed/web-projects';
import { useApiClient, useDocumentTitle, usePageBreadcrumb } from '@landed/web-shell';
import { isOnline, workerQueries } from '@landed/web-workers';
import { ArrowUp, Bot, FolderGit2, MessageSquare, Plus } from 'lucide-react';
import { useId, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
    AgentChatStatusBadge,
    agentChatQueries,
    chatFailureOf,
    chatTimeAgo,
    useStartAgentChat,
} from '../../../entities/agent-chat';
import { formatCost } from '../../../entities/chat';
import { ChatToolsField } from '../../../features/chat-tools';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import {
    agentOptionsOf,
    editsCode,
    GENERAL_AGENT,
    NEW_AGENT,
    spendLimitOf,
    type AgentOption,
} from '../model/agent-options';

/** The Project select's value for a chat without code. */
const NO_PROJECT = 'none';
/** How many recent chats the page lists below the form. */
const RECENT_CHATS = 3;

/** What the route gives the "New agent…" dialog (web-library's quick agent dialog). */
export interface NewAgentDialogSlotProps {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly onCreated: (agent: Agent) => void;
}

export interface NewChatPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
    /** The dialog "New agent…" opens; the item is not offered without it. */
    readonly renderNewAgentDialog?: (props: NewAgentDialogSlotProps) => ReactNode;
    /** The person's role: an Owner or an Admin may attach tools that change data. */
    readonly role?: Role;
}

/** The project's worker: the first online one with every repository of the project. */
function projectWorkerOf(
    project: Project | null,
    repositories: readonly Repository[],
    workers: readonly WorkerSummary[],
): WorkerSummary | undefined {
    if (project === null) return undefined;
    return workers
        .filter(isOnline)
        .find((worker) =>
            project.repositoryIds.every((id) =>
                repositories
                    .find((repository) => repository.id === id)
                    ?.locations.some((location) => location.workerId === worker.id),
            ),
        );
}

/**
 * `/chats/new`: the `h1` "New chat"; the Agent (General, the default, then the library's
 * agents, each with its model and rights, and "New agent…"), the optional Project, the Worker
 * the chat runs on (offline ones shown disabled), the pinned memories and the spend limit; the
 * first message with "Start chat"; and the person's recent chats. Titled "New chat – Landed".
 */
export function NewChatPage({ workspaceId, renderNewAgentDialog, role }: NewChatPageProps) {
    const { t, i18n } = useTranslation(ASSISTANT_NAMESPACE);
    useDocumentTitle(t('chats.newChat.title'));
    usePageBreadcrumb([
        { label: t('chats.heading'), to: '/chats' },
        { label: t('chats.newChat.heading'), to: '/chats/new' },
    ]);
    const api = useApiClient();
    const navigate = useNavigate();
    const ids = {
        agent: useId(),
        project: useId(),
        projectHint: useId(),
        worker: useId(),
        workerHint: useId(),
        memory: useId(),
        tools: useId(),
        limit: useId(),
        limitHint: useId(),
        message: useId(),
        error: useId(),
    };
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const projects = useQuery(projectQueries.list(api, workspaceId));
    const repositories = useQuery(repositoryQueries.list(api, workspaceId));
    const workers = useQuery(workerQueries.list(api, workspaceId));
    const chats = useQuery(agentChatQueries.list(api, workspaceId));
    const start = useStartAgentChat(workspaceId);

    const [agentValue, setAgentValue] = useState(GENERAL_AGENT);
    const [creatingAgent, setCreatingAgent] = useState(false);
    const [projectValue, setProjectValue] = useState(NO_PROJECT);
    const [workerChoice, setWorkerChoice] = useState<string | null>(null);
    const [memoryIds, setMemoryIds] = useState<string[]>([]);
    const [mcpServers, setMcpServers] = useState<AgentMcpServer[]>([]);
    const [limitText, setLimitText] = useState<string | null>(null);
    const [text, setText] = useState('');

    const options = agentOptionsOf(agents.data?.agents ?? []);
    const option: AgentOption =
        options.find((one) => one.value === agentValue) ?? (options[0] as AgentOption);
    const project = projects.data?.projects.find((one) => one.id === projectValue) ?? null;
    const allWorkers = workers.data?.workers ?? [];
    const projectRepos = (project?.repositoryIds ?? []).flatMap((id) => {
        const repository = repositories.data?.repositories.find((one) => one.id === id);
        return repository ? [repository] : [];
    });
    const preferred =
        projectWorkerOf(project, repositories.data?.repositories ?? [], allWorkers) ??
        allWorkers.find(isOnline);
    const chosen = allWorkers.find((worker) => worker.id === workerChoice && isOnline(worker));
    const worker = chosen ?? preferred;
    const limit = limitText ?? String(spendLimitOf(option.settings));
    const limitUsd = Number(limit);
    const limitValid =
        Number.isFinite(limitUsd) && limitUsd >= 0.1 && limitUsd <= MAX_CHAT_SPEND_LIMIT_USD;
    const scopes: MemoryScope[] = project
        ? [
              { kind: 'project', projectId: project.id },
              ...projectRepos.map((repository) => ({
                  kind: 'repository' as const,
                  repositoryKey: repository.key,
              })),
          ]
        : [];
    const web = option.settings.internet !== 'off';
    const canStart = text.trim() !== '' && worker !== undefined && limitValid;

    const submit = (event?: FormEvent) => {
        event?.preventDefault();
        if (!canStart || start.isPending) return;
        start.mutate(
            {
                agentId: option.id,
                projectId: project?.id ?? null,
                workerId: worker.id,
                memoryIds,
                mcpServers,
                spendLimitUsd: Math.round(limitUsd * 100) / 100,
                text: text.trim(),
            },
            {
                onSuccess: (chat) =>
                    void navigate({ to: '/chats/$chatId', params: { chatId: chat.id } }),
            },
        );
    };
    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            submit();
        }
    };

    const agentLine = (settings: AgentOption['settings']) =>
        [
            t(`chats.model.${settings.model}`),
            t(
                editsCode(settings)
                    ? 'chats.newChat.agentLine.edit'
                    : 'chats.newChat.agentLine.read',
            ),
            ...(editsCode(settings) ? [t('chats.newChat.agentLine.scratch')] : []),
            ...(settings.internet === 'off' ? [] : [t('chats.newChat.agentLine.web')]),
            ...(settings.skills.length > 0
                ? [t('chats.newChat.agentLine.skills', { count: settings.skills.length })]
                : []),
        ].join(' · ');
    const failure = start.isError ? chatFailureOf(start.error) : null;

    return (
        <div className="mx-auto flex w-full max-w-[47.5rem] flex-col gap-6 py-4">
            <div className="flex flex-col gap-1">
                <h1 className="text-h1 tracking-[-0.015em]">{t('chats.newChat.heading')}</h1>
                <p className="text-muted-foreground">{t('chats.newChat.intro')}</p>
            </div>
            <form className="flex flex-col gap-5" onSubmit={submit} noValidate>
                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="flex min-w-0 flex-col gap-1.5">
                        <span id={ids.agent} className="text-small font-semibold">
                            {t('chats.newChat.agent')}
                        </span>
                        <Select
                            value={option.value}
                            onValueChange={(value) => {
                                if (value === NEW_AGENT) {
                                    setCreatingAgent(true);
                                    return;
                                }
                                setAgentValue(value);
                                setLimitText(null);
                            }}
                        >
                            <SelectTrigger aria-labelledby={ids.agent} className="w-full">
                                <SelectValue>
                                    <span className="flex min-w-0 items-center gap-1.5">
                                        <Bot
                                            aria-hidden="true"
                                            className="size-3.5 shrink-0 text-link"
                                        />
                                        <span className="truncate">
                                            {option.settings.name} · {agentLine(option.settings)}
                                        </span>
                                    </span>
                                </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                {options.map((one) => (
                                    <SelectItem key={one.value} value={one.value}>
                                        <span className="flex items-start gap-2.5 py-0.5">
                                            <span
                                                aria-hidden="true"
                                                className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-ctl bg-info-bg text-info-text"
                                            >
                                                <Bot className="size-3.5" />
                                            </span>
                                            <span className="grid gap-0.5">
                                                <span className="flex items-center gap-1.5 font-semibold">
                                                    {one.id === null
                                                        ? t('chats.newChat.general')
                                                        : one.settings.name}
                                                    {one.id === null && (
                                                        <span className="rounded-sm bg-muted-bg px-1.5 text-[0.75rem] font-normal text-text-2">
                                                            {t('chats.newChat.default')}
                                                        </span>
                                                    )}
                                                </span>
                                                <span className="text-small text-muted-foreground">
                                                    {agentLine(one.settings)}
                                                </span>
                                            </span>
                                        </span>
                                    </SelectItem>
                                ))}
                                {renderNewAgentDialog && (
                                    <>
                                        <SelectSeparator />
                                        <SelectItem value={NEW_AGENT}>
                                            <span className="flex items-center gap-1.5 text-text-2">
                                                <Plus aria-hidden="true" className="size-3.5" />
                                                {t('chats.newChat.newAgent')}
                                            </span>
                                        </SelectItem>
                                    </>
                                )}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="flex min-w-0 flex-col gap-1.5">
                        <span id={ids.project} className="text-small font-semibold">
                            {t('chats.newChat.project')}
                            <span className="font-normal text-muted-foreground">
                                {' · '}
                                {t('chats.newChat.optional')}
                            </span>
                        </span>
                        <Select
                            value={projectValue}
                            onValueChange={(value) => {
                                setProjectValue(value);
                                setWorkerChoice(null);
                            }}
                        >
                            <SelectTrigger
                                aria-labelledby={ids.project}
                                aria-describedby={ids.projectHint}
                                className="w-full"
                            >
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value={NO_PROJECT}>
                                    {t('chats.newChat.noProject')}
                                </SelectItem>
                                {(projects.data?.projects ?? []).map((one) => (
                                    <SelectItem key={one.id} value={one.id}>
                                        <span className="flex items-center gap-1.5">
                                            <FolderGit2
                                                aria-hidden="true"
                                                className="size-3.5 text-muted-foreground"
                                            />
                                            {one.name}
                                        </span>
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <p id={ids.projectHint} className="text-small text-muted-foreground">
                            {project === null
                                ? t('chats.newChat.noProjectHint')
                                : projectRepos.length === 0
                                  ? t('chats.newChat.projectHintNoRepos')
                                  : t('chats.newChat.projectHint', {
                                        repos: new Intl.ListFormat(i18n.language).format(
                                            projectRepos.map(repositoryLabelOf),
                                        ),
                                    })}
                        </p>
                    </div>
                    <div className="flex min-w-0 flex-col gap-1.5">
                        <span id={ids.worker} className="text-small font-semibold">
                            {t('chats.newChat.worker')}
                        </span>
                        <Select value={worker?.id ?? ''} onValueChange={setWorkerChoice}>
                            <SelectTrigger
                                aria-labelledby={ids.worker}
                                aria-describedby={ids.workerHint}
                                className="w-full"
                            >
                                <SelectValue placeholder={t('chats.newChat.noWorker')} />
                            </SelectTrigger>
                            <SelectContent>
                                {allWorkers.map((one) => (
                                    <SelectItem
                                        key={one.id}
                                        value={one.id}
                                        disabled={!isOnline(one)}
                                    >
                                        <span className="flex items-center gap-1.5">
                                            <span
                                                aria-hidden="true"
                                                className={`size-2 rounded-full ${isOnline(one) ? 'bg-ok' : 'bg-line-3'}`}
                                            />
                                            {one.name}
                                            {!isOnline(one) && (
                                                <span className="text-muted-foreground">
                                                    {' · '}
                                                    {t('chats.newChat.offline')}
                                                </span>
                                            )}
                                        </span>
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <p id={ids.workerHint} className="text-small text-muted-foreground">
                            {worker === undefined && workers.data
                                ? t('chats.newChat.noWorker')
                                : t('chats.newChat.workerHint')}
                        </p>
                    </div>
                    <div className="flex min-w-0 flex-col gap-1.5">
                        <label htmlFor={ids.limit} className="text-small font-semibold">
                            {t('chats.newChat.spendLimit')}
                        </label>
                        <div className="relative">
                            <span
                                aria-hidden="true"
                                className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
                            >
                                $
                            </span>
                            <Input
                                id={ids.limit}
                                inputMode="decimal"
                                value={limit}
                                aria-invalid={!limitValid}
                                aria-describedby={ids.limitHint}
                                className="ps-6"
                                onChange={(event) => setLimitText(event.target.value)}
                            />
                        </div>
                        <p id={ids.limitHint} className="text-small text-muted-foreground">
                            {t('chats.newChat.spendLimitHint')}
                        </p>
                    </div>
                </div>
                <div className="flex flex-col gap-1.5">
                    <span id={ids.memory} className="text-small font-semibold">
                        {t('chats.newChat.memory')}
                    </span>
                    <MemoryPicker
                        workspaceId={workspaceId}
                        value={memoryIds}
                        onChange={setMemoryIds}
                        label={t('chats.newChat.memory')}
                        addLabel={t('chats.newChat.pin')}
                        chipIcon="pin"
                        scopes={scopes}
                    />
                    <p className="text-small text-muted-foreground">
                        {t('chats.newChat.memoryHint')}
                    </p>
                </div>
                <div className="flex flex-col gap-1.5 text-small">
                    <span id={ids.tools} className="font-semibold">
                        {t('chats.context.tools')}
                        <span className="font-normal text-muted-foreground">
                            {' · '}
                            {t('chats.newChat.optional')}
                        </span>
                    </span>
                    <ChatToolsField
                        workspaceId={workspaceId}
                        value={mcpServers}
                        onChange={setMcpServers}
                        agentServers={option.settings.mcpServers}
                        agentName={option.settings.name}
                        mayWrite={role === 'Owner' || role === 'Admin'}
                        note={t('chats.mcp.newChatHint')}
                    />
                </div>
                <div
                    {...focusRingField}
                    className={`flex flex-col rounded-panel border border-line-2 bg-raised transition-[border-color] duration-150 ${fieldFocusRing}`}
                >
                    <label htmlFor={ids.message} className="sr-only">
                        {t('chats.newChat.message')}
                    </label>
                    <textarea
                        id={ids.message}
                        value={text}
                        rows={4}
                        maxLength={MAX_CHAT_MESSAGE_LENGTH}
                        placeholder={t('chats.newChat.placeholder')}
                        aria-describedby={failure ? ids.error : undefined}
                        {...focusRingInside}
                        className="min-h-28 resize-y rounded-t-panel bg-transparent px-4 py-3 text-body outline-none placeholder:text-muted-foreground"
                        onChange={(event) => setText(event.target.value)}
                        onKeyDown={onKeyDown}
                    />
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line px-4 py-2.5 text-small text-text-2">
                        {worker && (
                            <span className="inline-flex items-center gap-1.5">
                                <span aria-hidden="true" className="size-2 rounded-full bg-ok" />
                                {t('chats.newChat.runsOn', { worker: worker.name })}
                            </span>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{web ? t('chats.newChat.webOn') : t('chats.newChat.webOff')}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                            {t('chats.newChat.limit', {
                                cost: formatCost(
                                    limitValid ? limitUsd : spendLimitOf(option.settings),
                                ),
                            })}
                        </span>
                        <Button
                            type="submit"
                            className="ms-auto"
                            disabled={!canStart}
                            loading={start.isPending}
                        >
                            {start.isPending
                                ? t('chats.newChat.starting')
                                : t('chats.newChat.start')}
                            <ArrowUp aria-hidden="true" className="size-3.5" />
                        </Button>
                    </div>
                </div>
                {failure && (
                    <p
                        id={ids.error}
                        role="alert"
                        className="rounded-sm bg-err-bg px-3 py-2 text-small text-err-text"
                    >
                        {t(`chats.errors.${failure}`)}
                    </p>
                )}
            </form>
            {(chats.data?.chats.length ?? 0) > 0 && (
                <section aria-labelledby={`${ids.message}-recent`} className="flex flex-col gap-1">
                    <h2 id={`${ids.message}-recent`} className="text-body font-semibold">
                        {t('chats.newChat.recent')}
                    </h2>
                    <ul className="divide-y divide-line border-t border-line">
                        {(chats.data?.chats ?? []).slice(0, RECENT_CHATS).map((chat) => (
                            <li key={chat.id} className="flex items-center gap-3 py-2">
                                <MessageSquare
                                    aria-hidden="true"
                                    className="size-3.5 shrink-0 text-muted-foreground"
                                />
                                <Link
                                    to="/chats/$chatId"
                                    params={{ chatId: chat.id }}
                                    className="min-w-0 flex-1 truncate text-foreground no-underline hover:underline"
                                >
                                    {chat.title}
                                </Link>
                                <AgentChatStatusBadge status={chat.status} ticket={chat.ticket} />
                                <span className="w-20 text-end text-small whitespace-nowrap text-muted-foreground">
                                    {chatTimeAgo(chat.updatedAt, i18n.language)}
                                </span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            {renderNewAgentDialog?.({
                open: creatingAgent,
                onOpenChange: setCreatingAgent,
                onCreated: (agent) => {
                    setAgentValue(agent.id);
                    setLimitText(null);
                    setCreatingAgent(false);
                },
            })}
        </div>
    );
}
