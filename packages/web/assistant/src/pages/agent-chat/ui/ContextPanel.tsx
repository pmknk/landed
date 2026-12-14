import type {
    AgentChat,
    AgentMcpServer,
    AgentSettings,
    Memory,
    Skill,
    WorkerSummary,
} from '@landed/contracts';
import { MemoryPicker } from '@landed/web-library';
import { isOnline } from '@landed/web-workers';
import { Eye, FileCode2, Globe, Pin, Wrench, X } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { clockTime } from '../../../entities/agent-chat';
import { formatCost } from '../../../entities/chat';
import { ChatToolsField } from '../../../features/chat-tools';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';

export interface ContextPanelProps {
    readonly workspaceId: string;
    readonly chat: AgentChat;
    /** The agent's settings; undefined while they load. */
    readonly agent: AgentSettings | undefined;
    readonly projectName: string | null;
    /** The project's repositories by name, and their keys (for the memory scopes). */
    readonly repos: readonly { readonly key: string; readonly label: string }[];
    readonly memories: readonly Memory[];
    readonly skills: readonly Skill[];
    readonly worker: WorkerSummary | undefined;
    readonly onPinnedChange: (memoryIds: string[]) => void;
    readonly pinning: boolean;
    /** An Owner or an Admin: may attach tools that change data. */
    readonly mayWriteTools: boolean;
    readonly onMcpServersChange: (mcpServers: AgentMcpServer[]) => void;
}

/** The memories an agent of this chat sees: the workspace's, the project's and its repositories'. */
function visibleMemories(
    memories: readonly Memory[],
    projectId: string | null,
    repoKeys: readonly string[],
): Memory[] {
    return memories.filter(
        ({ scope, status }) =>
            status !== 'outdated' &&
            (scope.kind === 'workspace' ||
                (scope.kind === 'project' && scope.projectId === projectId) ||
                (scope.kind === 'repository' && repoKeys.includes(scope.repositoryKey))),
    );
}

/**
 * The chat's "Context": its Memory (pinned ones with Unpin, the ones the agent opened and
 * "Pin memory"), the agent's Skills, its Tools (web search, the code it reads or edits) and
 * the Session (worker, messages, cost of the limit).
 */
export function ContextPanel({
    workspaceId,
    chat,
    agent,
    projectName,
    repos,
    memories,
    skills,
    worker,
    onPinnedChange,
    pinning,
    mayWriteTools,
    onMcpServersChange,
}: ContextPanelProps) {
    const { t, i18n } = useTranslation(ASSISTANT_NAMESPACE);
    const headingId = useId();
    const nameOf = (id: string) => memories.find((memory) => memory.id === id)?.name ?? '…';
    const read = new Map<string, string>();
    for (const message of chat.messages) {
        for (const step of message.steps) {
            if (step.kind === 'memoryRead' && !read.has(step.label)) read.set(step.label, step.at);
        }
    }
    const seen = visibleMemories(
        memories,
        chat.projectId,
        repos.map((repo) => repo.key),
    ).length;
    const skillNames = (agent?.skills ?? []).map((ref) =>
        ref.kind === 'landed'
            ? (skills.find((skill) => skill.id === ref.skillId)?.name ?? '…')
            : ref.folder,
    );
    const web = agent?.internet ?? 'off';
    return (
        <aside
            aria-labelledby={headingId}
            className="relative flex min-h-0 flex-col overflow-y-auto border-line text-small max-lg:max-h-[30%] max-lg:border-t lg:w-[18.5rem] lg:shrink-0 lg:border-s"
        >
            <h2 id={headingId} className="px-4 pt-4 pb-1 text-body font-semibold">
                {t('chats.context.title')}
            </h2>
            <Section title={t('chats.context.memory')}>
                <p className="text-muted-foreground">{t('chats.context.pinned')}</p>
                {chat.memoryIds.length === 0 ? (
                    <p className="text-muted-foreground italic">{t('chats.context.noPinned')}</p>
                ) : (
                    <ul className="flex flex-wrap gap-1.5">
                        {chat.memoryIds.map((id) => (
                            <li
                                key={id}
                                className="inline-flex items-center gap-1 rounded-sm bg-info-bg py-0.5 ps-1.5 pe-0.5 font-mono text-mono-sm text-info-text"
                            >
                                <Pin aria-hidden="true" className="size-3" />
                                {nameOf(id)}
                                <button
                                    type="button"
                                    disabled={pinning}
                                    aria-label={t('chats.context.unpin', { name: nameOf(id) })}
                                    className="grid size-5 place-items-center rounded-sm hover:bg-info-text/10"
                                    onClick={() =>
                                        onPinnedChange(chat.memoryIds.filter((one) => one !== id))
                                    }
                                >
                                    <X aria-hidden="true" className="size-3" />
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
                {read.size > 0 && (
                    <>
                        <p className="mt-1 text-muted-foreground">{t('chats.context.read')}</p>
                        <ul className="grid gap-1">
                            {[...read.entries()].map(([name, at]) => (
                                <li key={name} className="flex flex-wrap items-center gap-1.5">
                                    <Eye
                                        aria-hidden="true"
                                        className="size-3 text-muted-foreground"
                                    />
                                    <span className="font-mono text-mono-sm font-semibold">
                                        {name}
                                    </span>
                                    <span className="text-muted-foreground">
                                        {t('chats.context.openedAt', {
                                            time: clockTime(at, i18n.language),
                                        })}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </>
                )}
                <MemoryPicker
                    workspaceId={workspaceId}
                    value={chat.memoryIds}
                    onChange={onPinnedChange}
                    label={t('chats.context.pinned')}
                    addLabel={t('chats.context.pin')}
                    chipIcon="pin"
                    hideChips
                    plainButton
                    disabled={pinning}
                    scopes={[
                        ...(chat.projectId === null
                            ? []
                            : [{ kind: 'project' as const, projectId: chat.projectId }]),
                        ...repos.map((repo) => ({
                            kind: 'repository' as const,
                            repositoryKey: repo.key,
                        })),
                    ]}
                />
                <p className="text-muted-foreground">
                    {t('chats.context.sees', {
                        agent: chat.agent.name,
                        count: seen,
                        scope: projectName ?? t('chats.context.workspaceScope'),
                    })}
                </p>
            </Section>
            <Section title={t('chats.context.skills')}>
                {skillNames.length === 0 ? (
                    <p className="text-muted-foreground italic">{t('chats.context.noSkills')}</p>
                ) : (
                    <ul className="flex flex-wrap gap-1.5">
                        {skillNames.map((name, index) => (
                            <li
                                key={`${name}-${index}`}
                                className="inline-flex items-center gap-1 rounded-sm bg-muted-bg px-1.5 py-0.5 text-text-2"
                            >
                                <Wrench aria-hidden="true" className="size-3" />
                                {name}
                            </li>
                        ))}
                    </ul>
                )}
                <p className="text-muted-foreground">
                    {t('chats.context.fromAgent', { agent: chat.agent.name })}
                </p>
            </Section>
            <Section title={t('chats.context.tools')}>
                <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5">
                    <dt className="flex items-center gap-1.5">
                        <Globe aria-hidden="true" className="size-3.5 text-muted-foreground" />
                        {t('chats.context.webSearch')}
                    </dt>
                    <dd className={web === 'off' ? 'text-muted-foreground' : 'text-ok-text'}>
                        {web === 'any'
                            ? t('chats.context.on')
                            : web === 'sites'
                              ? t('chats.context.sites')
                              : t('chats.context.off')}
                    </dd>
                    <dt className="flex min-w-0 items-center gap-1.5">
                        <FileCode2
                            aria-hidden="true"
                            className="size-3.5 shrink-0 text-muted-foreground"
                        />
                        <span className="truncate">
                            {repos.length === 0
                                ? t('chats.context.noCode')
                                : t('chats.context.code', {
                                      repos: repos.map((repo) => repo.label).join(', '),
                                  })}
                        </span>
                    </dt>
                    <dd className="text-muted-foreground">
                        {repos.length === 0
                            ? ''
                            : chat.editCode
                              ? t('chats.context.canEdit')
                              : t('chats.context.readOnly')}
                    </dd>
                </dl>
                <p className="text-muted-foreground">{t('chats.context.editNote')}</p>
                <h4 id="chat-mcp-servers" tabIndex={-1} className="mt-1 font-semibold">
                    {t('chats.mcp.title')}
                </h4>
                <ChatToolsField
                    workspaceId={workspaceId}
                    value={chat.mcpServers}
                    onChange={onMcpServersChange}
                    agentServers={agent?.mcpServers ?? []}
                    agentName={chat.agent.name}
                    mayWrite={mayWriteTools}
                    saving={pinning}
                    note={t('chats.mcp.nextMessage')}
                />
            </Section>
            <Section title={t('chats.context.session')}>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
                    <dt className="text-muted-foreground">{t('chats.context.worker')}</dt>
                    <dd className="flex items-center gap-1.5">
                        <span
                            aria-hidden="true"
                            className={`size-2 rounded-full ${worker && isOnline(worker) ? 'bg-ok' : 'bg-line-3'}`}
                        />
                        {worker?.name ?? '…'}
                        {worker && !isOnline(worker) && (
                            <span className="text-muted-foreground">
                                · {t('chats.newChat.offline')}
                            </span>
                        )}
                    </dd>
                    <dt className="text-muted-foreground">{t('chats.context.messageCount')}</dt>
                    <dd className="tabular-nums">{chat.messages.length}</dd>
                    <dt className="text-muted-foreground">{t('chats.context.cost')}</dt>
                    <dd className="tabular-nums">
                        {t('chats.context.costOf', {
                            cost: formatCost(chat.costUsd),
                            limit: formatCost(chat.spendLimitUsd),
                        })}
                    </dd>
                </dl>
                <p className="text-muted-foreground">
                    {chat.freshSession
                        ? t('chats.chat.freshSession', { worker: worker?.name ?? '' })
                        : t('chats.context.resumes')}
                </p>
            </Section>
        </aside>
    );
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
    const id = useId();
    return (
        <section
            aria-labelledby={id}
            className="grid gap-2 border-b border-line px-4 py-3.5 last:border-b-0"
        >
            <h3
                id={id}
                className="text-[0.75rem] font-semibold tracking-[0.04em] text-muted-foreground uppercase"
            >
                {title}
            </h3>
            {children}
        </section>
    );
}
