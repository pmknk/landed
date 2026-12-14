import { isReadOnlyMcpFilter, type AgentMcpServer } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Button,
    Checkbox,
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    SegmentedControl,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import {
    McpServerIcon,
    ToolRiskChip,
    readOnlyToolNames,
    riskyAllowedTools,
    toolRiskOf,
    type AttachableMcpServer,
    McpStatusChip,
    WorkerMcpHostsNote,
} from '@landed/web-library';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { accessOfFilter, filterOfAccess, type ChatToolAccess } from '../model/chat-tools';
import { TestConnectionLink } from './TestConnectionLink';

export interface AddMcpServerDialogProps {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** The servers it may add: the library's and the enabled ones from workers. */
    readonly servers: readonly AttachableMcpServer[];
    /** Changing an attached server's tools rather than adding one. */
    readonly editing?: AgentMcpServer;
    /** An Owner or an Admin may let tools through that change data. */
    readonly mayWrite: boolean;
    readonly saving: boolean;
    readonly onSave: (attached: AgentMcpServer) => void;
}

/**
 * "Add MCP server": the server (the library's, then those from workers), which of its tools
 * the chat's agent may call — its read-only tools (the default), picked tools, or all — with
 * each tool's risk, a warning when tools that may change data are let through, and "Test
 * connection" when its tools are not known yet. A Member may let read-only tools through only.
 */
export function AddMcpServerDialog({
    open,
    onOpenChange,
    servers,
    editing,
    mayWrite,
    saving,
    onSave,
}: AddMcpServerDialogProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const ids = { server: useId(), tools: useId() };
    const [serverId, setServerId] = useState(editing?.serverId ?? servers[0]?.id ?? '');
    const server = servers.find((one) => one.id === serverId);
    const readOnly = server === undefined ? [] : readOnlyToolNames(server);
    const initialAccess = (one: AttachableMcpServer | undefined): ChatToolAccess =>
        editing !== undefined && editing.serverId === one?.id
            ? accessOfFilter(editing, one)
            : one?.tools === null
              ? 'all'
              : one !== undefined && readOnlyToolNames(one).length > 0
                ? 'readOnly'
                : 'pick';
    const [access, setAccess] = useState<ChatToolAccess>(() => initialAccess(server));
    const [picked, setPicked] = useState<string[]>(() =>
        editing?.mode === 'only' ? [...editing.tools] : [],
    );
    const untested = server !== undefined && server.tools === null;
    const attached =
        server === undefined ? null : filterOfAccess(server.id, access, server, picked);
    const risky =
        attached === null || server === undefined ? [] : riskyAllowedTools(attached, server);
    const allowedByRole =
        attached !== null &&
        server !== undefined &&
        (mayWrite || isReadOnlyMcpFilter(attached, server));
    const empty = attached !== null && attached.mode === 'only' && attached.tools.length === 0;
    const canSave = attached !== null && allowedByRole && !empty;

    const pickServer = (id: string) => {
        setServerId(id);
        const next = servers.find((one) => one.id === id);
        setAccess(initialAccess(next));
        setPicked([]);
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('chats.mcp.cancel')} className="max-w-[34rem]">
                <form
                    onSubmit={(event) => {
                        event.preventDefault();
                        if (canSave && attached !== null) onSave(attached);
                    }}
                >
                    <DialogHeader>
                        <DialogTitle>
                            {editing === undefined
                                ? t('chats.mcp.addTitle')
                                : t('chats.mcp.editTitle')}
                        </DialogTitle>
                        <DialogDescription>{t('chats.mcp.addIntro')}</DialogDescription>
                    </DialogHeader>
                    <DialogBody className="grid gap-4 pt-2">
                        <div className="grid gap-1.5">
                            <span id={ids.server} className="text-small font-semibold">
                                {t('chats.mcp.server')}
                            </span>
                            <Select
                                value={serverId}
                                onValueChange={pickServer}
                                disabled={editing !== undefined}
                            >
                                <SelectTrigger
                                    aria-labelledby={ids.server}
                                    className="w-full min-w-0 [&>span]:min-w-0 [&>span]:flex-1"
                                >
                                    <SelectValue placeholder={t('chats.mcp.noServers')} />
                                </SelectTrigger>
                                <SelectContent>
                                    {servers.map((one) => (
                                        <SelectItem key={one.id} value={one.id}>
                                            <span className="flex w-full min-w-0 items-center gap-1.5">
                                                <McpServerIcon />
                                                <span className="flex-none font-mono">
                                                    {one.name}
                                                </span>
                                                <span className="min-w-0 truncate text-small text-muted-foreground">
                                                    {' · '}
                                                    {one.tools === null
                                                        ? t('chats.mcp.notTested')
                                                        : t('chats.mcp.toolCount', {
                                                              count: one.tools.length,
                                                          })}
                                                    {one.worker !== undefined &&
                                                        ` · ${t('chats.mcp.fromWorker', { on: one.worker.on })}`}
                                                </span>
                                                {one.worker !== undefined && (
                                                    <span className="ms-auto flex-none">
                                                        <McpStatusChip
                                                            size="xs"
                                                            status={one.worker.status}
                                                        />
                                                    </span>
                                                )}
                                            </span>
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            {server !== undefined && server.description !== '' && (
                                <p className="text-small text-muted-foreground">
                                    {server.description}
                                </p>
                            )}
                        </div>
                        {server?.worker !== undefined && attached !== null && (
                            <WorkerMcpHostsNote
                                attached={attached}
                                worker={server.worker}
                                name={server.name}
                            />
                        )}
                        {server !== undefined && untested && (
                            <Alert variant="info">
                                <AlertDescription>
                                    {mayWrite
                                        ? t('chats.mcp.untestedAdmin')
                                        : t('chats.mcp.untestedMember')}{' '}
                                    <TestConnectionLink server={server} />
                                </AlertDescription>
                            </Alert>
                        )}
                        {server !== undefined && !untested && (
                            <div className="grid gap-2">
                                <SegmentedControl
                                    legend={t('chats.mcp.access')}
                                    value={access}
                                    onValueChange={(value) => {
                                        const next =
                                            value === 'all' || value === 'pick'
                                                ? value
                                                : 'readOnly';
                                        setAccess(next);
                                        if (next === 'pick' && picked.length === 0) {
                                            setPicked(readOnly);
                                        }
                                    }}
                                    options={[
                                        {
                                            value: 'readOnly',
                                            label: t('chats.mcp.readOnly'),
                                            disabled: readOnly.length === 0,
                                        },
                                        { value: 'pick', label: t('chats.mcp.pick') },
                                        {
                                            value: 'all',
                                            label: t('chats.mcp.all'),
                                            disabled: !mayWrite,
                                        },
                                    ]}
                                />
                                {!mayWrite && (
                                    <p className="text-small text-muted-foreground">
                                        {t('chats.mcp.memberNote')}
                                    </p>
                                )}
                                {readOnly.length === 0 && (
                                    <p className="text-small text-muted-foreground">
                                        {t('chats.mcp.noReadOnly')}
                                    </p>
                                )}
                                <fieldset className="grid gap-1" aria-describedby={ids.tools}>
                                    <legend
                                        id={ids.tools}
                                        className="mb-1 text-small text-muted-foreground"
                                    >
                                        {access === 'pick'
                                            ? t('chats.mcp.pickLegend')
                                            : t('chats.mcp.toolsLegend')}
                                    </legend>
                                    <ul className="grid gap-1">
                                        {(server.tools ?? []).map((tool) => {
                                            const risk = toolRiskOf(tool, server.readOnlyTools);
                                            const on =
                                                attached?.mode === 'all' ||
                                                (attached?.tools.includes(tool.name) ?? false);
                                            return (
                                                <li
                                                    key={tool.name}
                                                    className="flex flex-wrap items-center gap-x-2 gap-y-0.5"
                                                >
                                                    <Checkbox
                                                        label={
                                                            <span className="font-mono text-mono-sm">
                                                                {tool.name}
                                                            </span>
                                                        }
                                                        checked={on}
                                                        disabled={
                                                            access !== 'pick' ||
                                                            (!mayWrite && risk !== 'readOnly')
                                                        }
                                                        onChange={(event) =>
                                                            setPicked((now) =>
                                                                event.target.checked
                                                                    ? [...now, tool.name]
                                                                    : now.filter(
                                                                          (one) =>
                                                                              one !== tool.name,
                                                                      ),
                                                            )
                                                        }
                                                    />
                                                    <ToolRiskChip risk={risk} />
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </fieldset>
                            </div>
                        )}
                        {risky.length > 0 && (
                            <Alert variant="warn">
                                <AlertDescription>
                                    {t('chats.mcp.riskyWarning', {
                                        count: risky.length,
                                        names: risky.join(', '),
                                    })}
                                </AlertDescription>
                            </Alert>
                        )}
                        {untested && mayWrite && (
                            <Alert variant="warn">
                                <AlertDescription>
                                    {t('chats.mcp.untestedWarning')}
                                </AlertDescription>
                            </Alert>
                        )}
                    </DialogBody>
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={() => onOpenChange(false)}
                        >
                            {t('chats.mcp.cancel')}
                        </Button>
                        <Button type="submit" disabled={!canSave} loading={saving}>
                            {editing === undefined ? t('chats.mcp.add') : t('chats.mcp.save')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
