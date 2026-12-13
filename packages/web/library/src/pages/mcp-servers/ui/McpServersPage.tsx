import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
    CreateMcpServerInput,
    LibraryErrorCode,
    McpServerItem,
    McpTransport,
    type Agent,
} from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Badge,
    Button,
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Field,
    Input,
    SegmentedControl,
} from '@landed/design-system';
import { ApiError, LoadFailed, useApiClient, useDocumentTitle } from '@landed/web-shell';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import {
    MCP_SERVER_QUERY_ROOT,
    McpServerIcon,
    mcpServerQueries,
    mcpServersPath,
    readOnlyToolNames,
} from '../../../entities/mcp-server';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';

const CARD =
    'relative flex w-full flex-col gap-3 rounded-panel border border-line bg-background p-4 shadow-[0_1px_2px_var(--line)] transition-[border-color,box-shadow] duration-150 hover:border-line-3 has-focus-visible:shadow-focus';
const COVER_LINK =
    "text-foreground no-underline outline-none after:absolute after:inset-0 after:rounded-panel after:content-[''] hover:underline";

export interface McpServersPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
}

/**
 * `/mcp-servers`: the workspace's MCP servers — whole servers agents may use (all their tools,
 * or some) — as cards: name, how it is reached, its tools (read-only ones counted) and the
 * agents that attach it. "New MCP server" (Owner or Admin) opens a short form, then the
 * server's page.
 */
export function McpServersPage({ workspaceId }: McpServersPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const navigate = useNavigate();
    const canEdit = useCanEditLibrary();
    const [creating, setCreating] = useState(false);
    useDocumentTitle(t('mcpServers.title'));
    const servers = useQuery(mcpServerQueries.list(api, workspaceId));
    const agents = useQuery(agentQueries.list(api, workspaceId));

    return (
        <div className="flex flex-col gap-6">
            <header className="flex flex-wrap items-end gap-4">
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <h1 className="text-h1">{t('mcpServers.heading')}</h1>
                    <p className="max-w-[46rem] text-muted-foreground">{t('mcpServers.intro')}</p>
                </div>
                {canEdit && (
                    <Button type="button" onClick={() => setCreating(true)}>
                        <Plus aria-hidden="true" className="size-4!" />
                        {t('mcpServers.new')}
                    </Button>
                )}
            </header>
            {servers.isError || agents.isError ? (
                <LoadFailed
                    onRetry={() => {
                        void servers.refetch();
                        void agents.refetch();
                    }}
                />
            ) : servers.data === undefined || agents.data === undefined ? (
                <div aria-busy="true" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    <span aria-hidden="true" className="m-skel h-36 rounded-panel" />
                    <span aria-hidden="true" className="m-skel h-36 rounded-panel" />
                </div>
            ) : servers.data.servers.length === 0 ? (
                <div className="flex flex-col items-start gap-2 rounded-panel border border-dashed border-line-3 p-6">
                    <h2 className="text-h3">{t('mcpServers.empty.heading')}</h2>
                    <p className="max-w-[40rem] text-muted-foreground">
                        {t('mcpServers.empty.text')}
                    </p>
                </div>
            ) : (
                <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {servers.data.servers.map((server) => (
                        <li key={server.id} className="flex">
                            <ServerCard server={server} agents={agents.data.agents} />
                        </li>
                    ))}
                </ul>
            )}
            <NewMcpServerDialog
                workspaceId={workspaceId}
                open={creating}
                onOpenChange={setCreating}
                onCreated={(server) =>
                    void navigate({ to: '/mcp-servers/$serverId', params: { serverId: server.id } })
                }
            />
        </div>
    );
}

function ServerCard({
    server,
    agents,
}: {
    readonly server: McpServerItem;
    readonly agents: readonly Agent[];
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const usedBy = agents.filter((agent) =>
        agent.mcpServers.some(({ serverId }) => serverId === server.id),
    );
    const reach =
        server.transport === 'stdio' ? [server.command, ...server.args].join(' ') : server.url;
    const readOnly = readOnlyToolNames(server).length;
    return (
        <article className={CARD}>
            <div className="flex items-center gap-3">
                <McpServerIcon />
                <h2 className="min-w-0 flex-1 font-mono text-body font-semibold [overflow-wrap:anywhere]">
                    <Link
                        to="/mcp-servers/$serverId"
                        params={{ serverId: server.id }}
                        className={COVER_LINK}
                    >
                        {server.name}
                    </Link>
                </h2>
                <Badge>{t(`mcp.transports.${server.transport}`)}</Badge>
            </div>
            {server.description !== '' && (
                <p className="line-clamp-2 text-small text-text-2">{server.description}</p>
            )}
            <code className="truncate font-mono text-mono-sm text-muted-foreground">{reach}</code>
            <div className="flex flex-wrap items-center gap-2 text-small">
                {server.tools === null ? (
                    <Badge variant={server.toolsError === null ? 'neutral' : 'err'}>
                        {server.toolsError === null
                            ? t('mcpServers.notTested')
                            : t('mcpServers.testFailed')}
                    </Badge>
                ) : (
                    <>
                        <Badge variant="info">
                            {t('mcpServer.toolCount', { count: server.tools.length })}
                        </Badge>
                        <Badge variant="ok">
                            {t('mcpServers.readOnlyCount', { count: readOnly })}
                        </Badge>
                        {server.toolsError !== null && (
                            <Badge variant="err">{t('mcpServers.testFailed')}</Badge>
                        )}
                    </>
                )}
            </div>
            <p className="text-small text-muted-foreground">
                {usedBy.length === 0
                    ? t('mcpServer.usedByEmpty')
                    : t('mcpServers.usedBy', {
                          count: usedBy.length,
                          names: usedBy.map(({ name }) => name).join(', '),
                      })}
            </p>
        </article>
    );
}

interface NewMcpServerDialogProps {
    readonly workspaceId: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly onCreated: (server: McpServerItem) => void;
}

/** "New MCP server": its name and how it is reached; the rest on its page. */
function NewMcpServerDialog(props: NewMcpServerDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
            <DialogContent closeLabel={t('close')} className="max-w-[36rem] gap-0 p-0">
                {props.open && (
                    <NewMcpServerForm {...props} close={() => props.onOpenChange(false)} />
                )}
            </DialogContent>
        </Dialog>
    );
}

function NewMcpServerForm({
    workspaceId,
    onCreated,
    close,
}: NewMcpServerDialogProps & { readonly close: () => void }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const queryClient = useQueryClient();
    const [name, setName] = useState('');
    const [transport, setTransport] = useState<McpTransport>('stdio');
    const [command, setCommand] = useState('');
    const [args, setArgs] = useState('');
    const [url, setUrl] = useState('');
    const [error, setError] = useState<string | null>(null);
    const create = useMutation({
        mutationFn: (input: CreateMcpServerInput) =>
            api.post(mcpServersPath(workspaceId), input, McpServerItem),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: MCP_SERVER_QUERY_ROOT }),
    });

    async function submit(): Promise<void> {
        setError(null);
        const input = CreateMcpServerInput.safeParse({
            name,
            description: '',
            transport,
            command: transport === 'stdio' ? command : '',
            args: transport === 'stdio' && args.trim() !== '' ? args.trim().split(/\s+/) : [],
            url: transport === 'http' ? url : '',
            env: [],
            headers: [],
            readOnlyTools: [],
        });
        if (!input.success) {
            setError(t('mcpServer.nameRule'));
            return;
        }
        try {
            const made = await create.mutateAsync(input.data);
            close();
            onCreated(made);
        } catch (failure) {
            setError(
                failure instanceof ApiError &&
                    failure.code === LibraryErrorCode.enum.McpServerNameTaken
                    ? t('mcpServer.nameTaken')
                    : t('failed'),
            );
        }
    }

    return (
        <form
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
        >
            <DialogHeader className="gap-1 px-6 pt-6">
                <DialogTitle className="text-h2">{t('mcpServers.newTitle')}</DialogTitle>
                <DialogDescription>{t('mcpServers.newText')}</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-5 px-6 py-5">
                <Field label={t('mcpServer.name')} description={t('mcpServer.nameHint')}>
                    <Input
                        value={name}
                        autoComplete="off"
                        spellCheck={false}
                        className="font-mono"
                        placeholder="jira"
                        onChange={(event) => setName(event.target.value)}
                    />
                </Field>
                <SegmentedControl
                    legend={t('mcp.transport')}
                    value={transport}
                    onValueChange={(value) => setTransport(McpTransport.parse(value))}
                    options={McpTransport.options.map((value) => ({
                        value,
                        label: t(`mcp.transports.${value}`),
                    }))}
                />
                {transport === 'stdio' ? (
                    <>
                        <Field label={t('mcp.command')}>
                            <Input
                                value={command}
                                autoComplete="off"
                                spellCheck={false}
                                className="font-mono"
                                placeholder="uvx"
                                onChange={(event) => setCommand(event.target.value)}
                            />
                        </Field>
                        <Field label={t('mcp.args')} description={t('mcpServers.argsHint')}>
                            <Input
                                value={args}
                                autoComplete="off"
                                spellCheck={false}
                                className="font-mono"
                                placeholder="mcp-atlassian"
                                onChange={(event) => setArgs(event.target.value)}
                            />
                        </Field>
                    </>
                ) : (
                    <Field label={t('mcp.url')}>
                        <Input
                            value={url}
                            autoComplete="off"
                            spellCheck={false}
                            className="font-mono"
                            placeholder="https://mcp.linear.app/mcp"
                            onChange={(event) => setUrl(event.target.value)}
                        />
                    </Field>
                )}
                {error && (
                    <Alert variant="err" role="alert">
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                )}
            </DialogBody>
            <DialogFooter className="border-t border-line px-6 py-4">
                <Button type="button" variant="secondary" onClick={close}>
                    {t('cancel')}
                </Button>
                <Button
                    type="submit"
                    disabled={name.trim() === ''}
                    loading={create.isPending}
                    loadingLabel=""
                >
                    {t('mcpServers.create')}
                </Button>
            </DialogFooter>
        </form>
    );
}
