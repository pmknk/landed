import { useQuery } from '@tanstack/react-query';
import { type AgentMcpServer } from '@landed/contracts';
import { Button } from '@landed/design-system';
import {
    McpServerIcon,
    attachableServersOf,
    isGoneFromWorkers,
    mcpServerQueries,
    type AttachableMcpServer,
    McpStatusChip,
} from '@landed/web-library';
import { useApiClient } from '@landed/web-shell';
import { Plus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { chatToolSummaryOf } from '../model/chat-tools';
import { AddMcpServerDialog } from './AddMcpServerDialog';
import { TestConnectionLink } from './TestConnectionLink';

export interface ChatToolsFieldProps {
    readonly workspaceId: string;
    /** The MCP servers the chat attaches, with their filters. */
    readonly value: readonly AgentMcpServer[];
    readonly onChange: (next: AgentMcpServer[]) => void;
    /** The chat's agent's own servers: shown, not removable here. */
    readonly agentServers?: readonly AgentMcpServer[];
    readonly agentName?: string;
    /** An Owner or an Admin: may let tools through that change data. */
    readonly mayWrite: boolean;
    /** A change is being saved. */
    readonly saving?: boolean;
    /** A note under the list, e.g. that changes apply from the next message. */
    readonly note?: string;
}

/**
 * A chat's MCP servers: a chip for each — "jira-landed · 4 tools · read-only", with "Test
 * connection" when its tools are not known — the agent's own servers beside them, and "+ Add
 * MCP server", which opens the picker. A chip's name changes its tools; × removes it.
 */
export function ChatToolsField({
    workspaceId,
    value,
    onChange,
    agentServers = [],
    agentName,
    mayWrite,
    saving = false,
    note,
}: ChatToolsFieldProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const api = useApiClient();
    const addRef = useRef<HTMLButtonElement>(null);
    const list = useQuery(mcpServerQueries.list(api, workspaceId));
    const all = attachableServersOf(list.data);
    const byId = new Map(all.map((server) => [server.id, server]));
    const [dialog, setDialog] = useState<{ editing?: AgentMcpServer } | null>(null);
    const onChat = new Set(value.map(({ serverId }) => serverId));
    const fromAgent = agentServers.filter(({ serverId }) => !onChat.has(serverId));
    const addable = all.filter(
        (server) =>
            !onChat.has(server.id) &&
            server.worker?.enabled !== false &&
            !isGoneFromWorkers(server),
    );

    const save = (attached: AgentMcpServer) => {
        onChange(
            onChat.has(attached.serverId)
                ? value.map((one) => (one.serverId === attached.serverId ? attached : one))
                : [...value, attached],
        );
        setDialog(null);
    };

    return (
        <div className="grid gap-2">
            {value.length === 0 && fromAgent.length === 0 && (
                <p className="text-muted-foreground italic">{t('chats.mcp.none')}</p>
            )}
            {(value.length > 0 || fromAgent.length > 0) && (
                <ul className="flex flex-col gap-1.5" aria-label={t('chats.mcp.listLabel')}>
                    {value.map((attached) => (
                        <ServerChip
                            key={attached.serverId}
                            attached={attached}
                            server={byId.get(attached.serverId)}
                            replacesAgent={agentServers.some(
                                ({ serverId }) => serverId === attached.serverId,
                            )}
                            disabled={saving}
                            onEdit={() => setDialog({ editing: attached })}
                            onRemove={() => {
                                onChange(value.filter((one) => one.serverId !== attached.serverId));
                                requestAnimationFrame(() => addRef.current?.focus());
                            }}
                        />
                    ))}
                    {fromAgent.map((attached) => (
                        <ServerChip
                            key={attached.serverId}
                            attached={attached}
                            server={byId.get(attached.serverId)}
                            agentName={agentName}
                        />
                    ))}
                </ul>
            )}
            <div>
                <Button
                    ref={addRef}
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={saving || addable.length === 0}
                    onClick={() => setDialog({})}
                >
                    <Plus aria-hidden="true" className="size-3.5!" />
                    {t('chats.mcp.addButton')}
                </Button>
            </div>
            {list.data !== undefined && all.length === 0 && (
                <p className="text-muted-foreground">{t('chats.mcp.noneInWorkspace')}</p>
            )}
            {note !== undefined && <p className="text-muted-foreground">{note}</p>}
            {dialog !== null && (
                <AddMcpServerDialog
                    open
                    onOpenChange={(open) => {
                        if (!open) setDialog(null);
                    }}
                    servers={
                        dialog.editing === undefined
                            ? addable
                            : all.filter(({ id }) => id === dialog.editing?.serverId)
                    }
                    editing={dialog.editing}
                    mayWrite={mayWrite}
                    saving={saving}
                    onSave={save}
                />
            )}
        </div>
    );
}

interface ServerChipProps {
    readonly attached: AgentMcpServer;
    readonly server: AttachableMcpServer | undefined;
    /** Shown as the agent's own server, not removable. */
    readonly agentName?: string;
    /** The agent has it too: the chat's filter is the one used. */
    readonly replacesAgent?: boolean;
    readonly disabled?: boolean;
    readonly onEdit?: () => void;
    readonly onRemove?: () => void;
}

function ServerChip({
    attached,
    server,
    agentName,
    replacesAgent = false,
    disabled = false,
    onEdit,
    onRemove,
}: ServerChipProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const summary = chatToolSummaryOf(attached, server);
    const name = server?.name ?? t('chats.mcp.deleted');
    const parts = [
        summary.count === null
            ? attached.mode === 'all'
                ? t('chats.mcp.allTools')
                : t('chats.mcp.toolCount', { count: attached.tools.length })
            : t('chats.mcp.toolCount', { count: summary.count }),
        summary.untested
            ? t('chats.mcp.notTested')
            : summary.access === 'readOnly'
              ? t('chats.mcp.readOnlyShort')
              : t('chats.mcp.mayChange'),
    ];
    const tone =
        summary.access === 'readOnly'
            ? 'bg-ok-bg text-ok-text'
            : summary.access === 'mayChange'
              ? 'bg-warn-bg text-warn-text'
              : 'bg-muted-bg text-text-2';
    return (
        <li className="grid gap-0.5">
            <span
                className={`inline-flex max-w-full items-center gap-1.5 justify-self-start rounded-sm py-0.5 ps-1.5 ${onRemove ? 'pe-0.5' : 'pe-1.5'} ${tone}`}
            >
                <McpServerIcon />
                {onEdit ? (
                    <button
                        type="button"
                        disabled={disabled}
                        className="min-w-0 truncate text-start hover:underline"
                        aria-label={t('chats.mcp.edit', { name })}
                        onClick={onEdit}
                    >
                        <span className="font-mono text-mono-sm font-semibold">{name}</span>
                        {' · '}
                        {parts.join(' · ')}
                    </button>
                ) : (
                    <span className="min-w-0 truncate">
                        <span className="font-mono text-mono-sm font-semibold">{name}</span>
                        {' · '}
                        {parts.join(' · ')}
                    </span>
                )}
                {onRemove && (
                    <button
                        type="button"
                        disabled={disabled}
                        aria-label={t('chats.mcp.remove', { name })}
                        className="grid size-5 shrink-0 place-items-center rounded-sm hover:bg-foreground/10"
                        onClick={onRemove}
                    >
                        <X aria-hidden="true" className="size-3" />
                    </button>
                )}
            </span>
            {agentName !== undefined && (
                <span className="text-muted-foreground">
                    {t('chats.mcp.fromAgent', { agent: agentName })}
                </span>
            )}
            {replacesAgent && (
                <span className="text-muted-foreground">{t('chats.mcp.replacesAgent')}</span>
            )}
            {server?.worker !== undefined && server.worker.status !== 'connected' && (
                <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                    <McpStatusChip
                        size="xs"
                        status={server.worker.status}
                        reason={
                            server.worker.hosts.find(({ status }) => status === 'failed')
                                ?.statusReason ?? null
                        }
                    />
                    {(server.worker.status === 'failed' ||
                        server.worker.status === 'needsSignIn') &&
                        t('chats.mcp.notConnected')}
                </span>
            )}
            {summary.untested && server !== undefined && (
                <span className="text-muted-foreground">
                    {t('chats.mcp.untestedChip')} <TestConnectionLink server={server} />
                </span>
            )}
        </li>
    );
}
