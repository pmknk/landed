import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
    isTestRunOver,
    LibraryErrorCode,
    MCP_PREREQUISITES,
    mcpTemplateOf,
    McpServerItem,
    McpTransport,
    UpdateMcpServerInput,
    mcpServerToolName,
    type Agent,
    type McpServerSettings,
} from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    Badge,
    Button,
    Checkbox,
    CopyButton,
    Field,
    Input,
    SegmentedControl,
} from '@landed/design-system';
import {
    ApiError,
    COMMON_NAMESPACE,
    LoadFailed,
    useAnnounce,
    useApiClient,
    useDocumentTitle,
    usePageBreadcrumb,
} from '@landed/web-shell';
import { Bot, PlugZap, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import {
    MCP_SERVER_QUERY_ROOT,
    McpServerIcon,
    McpStatusChip,
    McpTemplateIcon,
    ToolRiskChip,
    allowedToolCount,
    libraryMcpStatusOf,
    mcpServerPath,
    mcpServerQueries,
    toolRiskOf,
} from '../../../entities/mcp-server';
import { TestRunOutcome, TestTarget, useTestRun, type TestPlace } from '../../../entities/test-run';
import { HeadersField } from '../../../features/edit-block';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
import { Code } from '../../../shared/ui/Code';
import { EditorSection } from '../../../shared/ui/EditorSection';
import { ItemActionsMenu } from '../../../shared/ui/ItemActionsMenu';
import { RailCard } from '../../../shared/ui/RailCard';
import { CODE_TEXTAREA, TEXTAREA } from '../../../shared/ui/text-styles';

const NOT_FOUND = 404;
const CONFLICT = 409;

type Failure = 'invalid' | 'conflict' | 'nameTaken' | 'failed';

export interface McpServerEditorPageProps {
    readonly workspaceId: string;
    readonly serverId: string;
}

/**
 * `/mcp-servers/$serverId`: a whole MCP server agents may use — its name, what it is for, how
 * a worker starts or reaches it (env variables and headers may read worker secrets by name),
 * "Test connection" on a worker that lists its tools (kept on the server, with read-only and
 * destructive hints), tools a person marks as read-only, and the agents that attach it. Only
 * an Owner or an Admin edits or tests it; a Member sees it read-only.
 */
export function McpServerEditorPage({ workspaceId, serverId }: McpServerEditorPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const navigate = useNavigate();
    const canEdit = useCanEditLibrary();
    const [loadCount, setLoadCount] = useState(0);
    const server = useQuery(mcpServerQueries.detail(api, workspaceId, serverId));
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const name = server.data?.name;
    useDocumentTitle(name ? t('mcpServer.title', { name }) : t('mcpServers.title'));
    usePageBreadcrumb(
        name
            ? [
                  { label: tCommon('workspaceNav.mcpServers'), to: '/mcp-servers' },
                  { label: name, to: `/mcp-servers/${serverId}` },
              ]
            : undefined,
    );
    const back = () => void navigate({ to: '/mcp-servers' });
    // The editor keeps its draft; a test's result reaches it through the query's data.
    const [first, setFirst] = useState<McpServerItem | null>(null);
    useEffect(() => {
        if (first === null && server.data) setFirst(server.data);
    }, [first, server.data]);

    if (first && server.data && agents.data) {
        return (
            <McpServerEditor
                key={`${first.id}:${loadCount}`}
                workspaceId={workspaceId}
                initial={first}
                live={server.data}
                agents={agents.data.agents}
                canEdit={canEdit}
                onCancel={back}
                onDeleted={back}
                onReload={() => {
                    void server.refetch().then((result) => {
                        if (result.data) setFirst(result.data);
                        setLoadCount((count) => count + 1);
                    });
                }}
                onTested={() => void server.refetch()}
            />
        );
    }
    if (server.error instanceof ApiError && server.error.status === NOT_FOUND) {
        return (
            <div className="flex flex-col items-start gap-3">
                <h1 className="text-h1">{tCommon('notFound.heading')}</h1>
                <p className="text-muted-foreground">{t('mcpServer.notFound')}</p>
                <Button asChild variant="secondary">
                    <Link to="/mcp-servers">{t('mcpServer.back')}</Link>
                </Button>
            </div>
        );
    }
    if (server.isError || agents.isError) {
        return (
            <LoadFailed
                onRetry={() => {
                    void server.refetch();
                    void agents.refetch();
                }}
            />
        );
    }
    return (
        <div aria-busy="true" className="flex flex-col gap-4">
            <p className="sr-only">{tCommon('pending')}</p>
            <span aria-hidden="true" className="m-skel h-14 w-80 rounded-box" />
            <span aria-hidden="true" className="m-skel h-64 w-full rounded-box" />
        </div>
    );
}

interface McpServerEditorProps {
    readonly workspaceId: string;
    /** The server as the editor started from. */
    readonly initial: McpServerItem;
    /** The server as it is now: its tools and its last test. */
    readonly live: McpServerItem;
    readonly agents: readonly Agent[];
    readonly canEdit: boolean;
    readonly onCancel: () => void;
    readonly onDeleted: () => void;
    readonly onReload: () => void;
    readonly onTested: () => void;
}

/** A server's settings as the editor holds them. */
function settingsOf(server: McpServerItem): McpServerSettings {
    return {
        name: server.name,
        description: server.description,
        transport: server.transport,
        command: server.command,
        args: [...server.args],
        url: server.url,
        env: server.env.map((one) => ({ ...one })),
        headers: server.headers.map((one) => ({ ...one })),
        readOnlyTools: [...server.readOnlyTools],
        templateId: server.templateId,
    };
}

/** An instant as the page shows it: "Dec 13, 14:02". */
function shortInstant(iso: string, locale: string): string {
    return new Intl.DateTimeFormat(locale, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    }).format(new Date(iso));
}

function McpServerEditor({
    workspaceId,
    initial,
    live,
    agents,
    canEdit,
    onCancel,
    onDeleted,
    onReload,
    onTested,
}: McpServerEditorProps) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const queryClient = useQueryClient();
    const titleId = useId();
    const [version, setVersion] = useState(initial.version);
    const [saved, setSaved] = useState(() => settingsOf(initial));
    const [draft, setDraft] = useState(() => settingsOf(initial));
    const [failure, setFailure] = useState<Failure | null>(null);
    const failureRef = useRef<HTMLDivElement>(null);
    const [deleteOpen, setDeleteOpen] = useState(false);
    const [place, setPlace] = useState<TestPlace>({ workerId: null, projectId: null });
    const test = useTestRun(workspaceId);
    const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
    const set = (next: Partial<McpServerSettings>) => setDraft((was) => ({ ...was, ...next }));
    const usedBy = agents.flatMap((agent) => {
        const attached = agent.mcpServers.find(({ serverId }) => serverId === live.id);
        return attached === undefined ? [] : [{ agent, attached }];
    });
    const testOver = test.run !== undefined && isTestRunOver(test.run.state);
    const testRunId = test.run?.id;
    useEffect(() => {
        if (testOver) onTested();
        // Once per test run, when it is over.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [testOver, testRunId]);

    const save = useMutation({
        mutationFn: (input: UpdateMcpServerInput) =>
            api.put(mcpServerPath(workspaceId, live.id), input, McpServerItem),
        onSuccess: (item) => {
            queryClient.setQueryData(
                mcpServerQueries.detail(api, workspaceId, item.id).queryKey,
                item,
            );
            void queryClient.invalidateQueries({ queryKey: MCP_SERVER_QUERY_ROOT });
        },
    });
    const remove = useMutation({
        mutationFn: () => api.delete(mcpServerPath(workspaceId, live.id)),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: MCP_SERVER_QUERY_ROOT });
            void queryClient.invalidateQueries({ queryKey: ['agents'] });
        },
    });

    function fail(next: Failure): void {
        setFailure(next);
        requestAnimationFrame(() => failureRef.current?.focus());
    }

    async function submit(): Promise<void> {
        if (save.isPending || !canEdit) return;
        setFailure(null);
        const input = UpdateMcpServerInput.safeParse({ ...draft, version });
        if (!input.success) return fail('invalid');
        try {
            const item = await save.mutateAsync(input.data);
            const next = settingsOf(item);
            setVersion(item.version);
            setSaved(next);
            setDraft(next);
            announce(t('mcpServer.saved', { name: item.name }), { snackbar: 'ok' });
        } catch (error) {
            if (!(error instanceof ApiError)) return fail('failed');
            if (error.code === LibraryErrorCode.enum.McpServerNameTaken) return fail('nameTaken');
            if (error.status === CONFLICT) return fail('conflict');
            fail('failed');
        }
    }

    function startTest(): void {
        if (place.workerId === null || dirty) return;
        const { name, transport, command, args, url, env, headers } = saved;
        test.start({
            kind: 'listTools',
            workerId: place.workerId,
            projectId: null,
            server: { name, transport, command, args, url, env, headers },
            mcpServerId: live.id,
        });
    }

    const template = mcpTemplateOf(saved.templateId);
    const secretNames = [
        ...new Set(
            [...saved.env, ...saved.headers].flatMap(({ value }) =>
                typeof value === 'string' ? [] : [value.secret],
            ),
        ),
    ];
    const tools = live.tools ?? [];
    const readOnlyCount = tools.filter(
        (tool) => toolRiskOf(tool, draft.readOnlyTools) === 'readOnly',
    ).length;
    const nameError =
        failure === 'nameTaken'
            ? t('mcpServer.nameTaken')
            : failure === 'invalid' &&
                (!/^[a-z](?:[a-z0-9]|-(?=[a-z0-9]))*$/.test(draft.name.trim()) ||
                    draft.name.trim() === 'landed')
              ? t('mcpServer.nameRule')
              : undefined;

    return (
        <form
            noValidate
            aria-labelledby={titleId}
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
            className="grid gap-x-8 gap-y-6 min-[75rem]:grid-cols-[minmax(0,1fr)_19rem]"
        >
            <header className="flex flex-wrap items-center gap-4 border-b border-line pb-5 min-[75rem]:col-span-2">
                {template ? (
                    <McpTemplateIcon icon={template.icon} category={template.category} size="lg" />
                ) : (
                    <McpServerIcon size="lg" />
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-caption font-semibold tracking-[0.06em] text-info-text uppercase">
                        {t('mcpServer.eyebrow')}
                    </span>
                    <h1
                        id={titleId}
                        className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]"
                    >
                        {saved.name}{' '}
                        <span className="text-body font-normal text-muted-foreground">
                            {t('mcpServer.version', { version })}
                        </span>
                    </h1>
                    <span className="flex">
                        <McpStatusChip {...libraryMcpStatusOf(live)} />
                    </span>
                    {template && (
                        <p className="text-small text-muted-foreground">
                            {t('mcpTemplates.fromTemplate', { name: template.name })} ·{' '}
                            <a
                                href={template.docsUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-link underline underline-offset-3"
                            >
                                {t('mcpTemplates.docs')}
                            </a>
                        </p>
                    )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="secondary" onClick={onCancel}>
                        {t('cancel')}
                    </Button>
                    {canEdit && (
                        <Button
                            type="submit"
                            disabled={!dirty}
                            loading={save.isPending}
                            loadingLabel={t('mcpServer.saving')}
                        >
                            {t('mcpServer.save')}
                        </Button>
                    )}
                    {canEdit && (
                        <>
                            <ItemActionsMenu
                                actions={[
                                    {
                                        key: 'delete',
                                        label: t('mcpServer.delete'),
                                        icon: <Trash2 aria-hidden="true" />,
                                        onSelect: () => setDeleteOpen(true),
                                        destructive: true,
                                    },
                                ]}
                            />
                            <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                                <AlertDialogContent>
                                    <AlertDialogHeader>
                                        <AlertDialogTitle>
                                            {t('mcpServer.deleteTitle', { name: saved.name })}
                                        </AlertDialogTitle>
                                        <AlertDialogDescription>
                                            {t('mcpServer.deleteText', { count: usedBy.length })}
                                        </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter>
                                        <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                                        <AlertDialogAction
                                            variant="destructive"
                                            loading={remove.isPending}
                                            onClick={(event) => {
                                                event.preventDefault();
                                                remove.mutate(undefined, {
                                                    onSuccess: () => {
                                                        announce(
                                                            t('mcpServer.deleted', {
                                                                name: saved.name,
                                                            }),
                                                            { snackbar: 'ok' },
                                                        );
                                                        onDeleted();
                                                    },
                                                    onError: () =>
                                                        announce(t('failed'), { snackbar: 'err' }),
                                                });
                                            }}
                                        >
                                            {t('mcpServer.delete')}
                                        </AlertDialogAction>
                                    </AlertDialogFooter>
                                </AlertDialogContent>
                            </AlertDialog>
                        </>
                    )}
                </div>
            </header>

            <div className="flex min-w-0 flex-col">
                {!canEdit && (
                    <Alert className="mb-4">
                        <AlertDescription>{t('mcpServer.readOnly')}</AlertDescription>
                    </Alert>
                )}
                {failure !== null && (
                    <div ref={failureRef} tabIndex={-1} className="mb-4 outline-none">
                        <Alert variant="err" role="alert">
                            <AlertDescription>
                                {failure === 'conflict' ? (
                                    <span className="flex flex-wrap items-center gap-2">
                                        {t('mcpServer.conflict')}
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="secondary"
                                            onClick={onReload}
                                        >
                                            {t('mcpServer.reload')}
                                        </Button>
                                    </span>
                                ) : (
                                    t(
                                        failure === 'nameTaken'
                                            ? 'mcpServer.nameTaken'
                                            : failure === 'invalid'
                                              ? 'mcpServer.invalid'
                                              : 'failed',
                                    )
                                )}
                            </AlertDescription>
                        </Alert>
                    </div>
                )}
                <EditorSection title={t('mcpServer.about')} text={t('mcpServer.aboutText')}>
                    <Field
                        label={t('mcpServer.name')}
                        description={t('mcpServer.nameHint')}
                        error={nameError}
                    >
                        <Input
                            value={draft.name}
                            readOnly={!canEdit}
                            autoComplete="off"
                            spellCheck={false}
                            className="font-mono"
                            onChange={(event) => set({ name: event.target.value })}
                        />
                    </Field>
                    <Field label={t('mcpServer.description')}>
                        <textarea
                            rows={2}
                            value={draft.description}
                            readOnly={!canEdit}
                            className={TEXTAREA}
                            onChange={(event) => set({ description: event.target.value })}
                        />
                    </Field>
                </EditorSection>

                <EditorSection
                    title={t('mcpServer.connection')}
                    text={t('mcpServer.connectionText')}
                >
                    <SegmentedControl
                        legend={t('mcp.transport')}
                        value={draft.transport}
                        onValueChange={(transport) =>
                            set({ transport: McpTransport.parse(transport) })
                        }
                        options={McpTransport.options.map((transport) => ({
                            value: transport,
                            label: t(`mcp.transports.${transport}`),
                            disabled: !canEdit && transport !== draft.transport,
                        }))}
                    />
                    {draft.transport === 'stdio' ? (
                        <>
                            <Field
                                label={t('mcp.command')}
                                description={t('mcpServer.commandHint')}
                            >
                                <Input
                                    value={draft.command}
                                    readOnly={!canEdit}
                                    autoComplete="off"
                                    spellCheck={false}
                                    placeholder="uvx"
                                    className="font-mono"
                                    onChange={(event) => set({ command: event.target.value })}
                                />
                            </Field>
                            <Field label={t('mcp.args')} description={t('mcp.argsHint')}>
                                <textarea
                                    rows={2}
                                    value={draft.args.join('\n')}
                                    readOnly={!canEdit}
                                    spellCheck={false}
                                    className={CODE_TEXTAREA}
                                    onChange={(event) =>
                                        set({
                                            args:
                                                event.target.value === ''
                                                    ? []
                                                    : event.target.value.split('\n'),
                                        })
                                    }
                                />
                            </Field>
                            <div className="flex flex-col gap-1.5">
                                <h3 className="font-medium">{t('mcp.env')}</h3>
                                <HeadersField
                                    headers={draft.env}
                                    onChange={(env) => set({ env })}
                                    readOnly={!canEdit}
                                    errors={{}}
                                    errorPath="env"
                                    what="env"
                                />
                            </div>
                        </>
                    ) : (
                        <>
                            <Field label={t('mcp.url')}>
                                <Input
                                    value={draft.url}
                                    readOnly={!canEdit}
                                    autoComplete="off"
                                    spellCheck={false}
                                    placeholder="https://mcp.example.com/mcp"
                                    className="font-mono"
                                    onChange={(event) => set({ url: event.target.value })}
                                />
                            </Field>
                            <div className="flex flex-col gap-1.5">
                                <h3 className="font-medium">{t('block.headers')}</h3>
                                <HeadersField
                                    headers={draft.headers}
                                    onChange={(headers) => set({ headers })}
                                    readOnly={!canEdit}
                                    errors={{}}
                                    errorPath="headers"
                                />
                            </div>
                        </>
                    )}
                    <p className="text-small text-muted-foreground">{t('mcpServer.secretsNote')}</p>
                </EditorSection>

                <EditorSection title={t('mcpServer.test')} text={t('mcpServer.testText')}>
                    {canEdit ? (
                        <div className="flex flex-col gap-2 rounded-box border border-line bg-surface px-3.5 py-3">
                            <TestTarget
                                workspaceId={workspaceId}
                                value={place}
                                onChange={setPlace}
                            />
                            <div className="flex flex-wrap items-center gap-3">
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    disabled={dirty || place.workerId === null || test.running}
                                    loading={test.running}
                                    loadingLabel={t('mcpServer.testing')}
                                    onClick={startTest}
                                >
                                    <PlugZap aria-hidden="true" className="size-3.5!" />
                                    {t('mcpServer.testButton')}
                                </Button>
                                {dirty && (
                                    <span className="text-small text-muted-foreground">
                                        {t('mcpServer.saveFirst')}
                                    </span>
                                )}
                            </div>
                            {test.failure !== null && (
                                <p role="alert" className="text-small text-err-text">
                                    {t(`testRun.startFailed.${test.failure}`)}
                                </p>
                            )}
                            {test.run &&
                                (test.run.state !== 'finished' || test.run.tools === null) && (
                                    <TestRunOutcome run={test.run} showData={false} />
                                )}
                        </div>
                    ) : (
                        <p className="text-small text-muted-foreground">
                            {t('mcpServer.testAdminOnly')}
                        </p>
                    )}
                    {live.toolsError !== null && (
                        <Alert variant="err">
                            <AlertDescription>
                                <span className="font-semibold">
                                    {t('mcpServer.lastTestFailed', {
                                        when:
                                            live.toolsErrorAt === null
                                                ? ''
                                                : shortInstant(live.toolsErrorAt, i18n.language),
                                    })}
                                </span>{' '}
                                {live.toolsError}
                            </AlertDescription>
                        </Alert>
                    )}
                </EditorSection>

                <EditorSection title={t('mcpServer.tools')} text={t('mcpServer.toolsText')}>
                    {live.tools === null ? (
                        <p className="text-small text-muted-foreground">
                            {t('mcpServer.toolsUnknown')}
                        </p>
                    ) : (
                        <>
                            <p className="flex flex-wrap items-center gap-2 text-small text-muted-foreground">
                                <span>
                                    {t('mcpServer.toolsSummary', {
                                        count: tools.length,
                                        readOnly: readOnlyCount,
                                    })}
                                </span>
                                {live.toolsCheckedAt !== null && (
                                    <span>
                                        ·{' '}
                                        {t('mcpServer.checkedAt', {
                                            when: shortInstant(live.toolsCheckedAt, i18n.language),
                                        })}
                                    </span>
                                )}
                            </p>
                            <ul
                                aria-label={t('mcpServer.tools')}
                                className="overflow-hidden rounded-box border border-line"
                            >
                                {tools.map((tool) => {
                                    const risk = toolRiskOf(tool, draft.readOnlyTools);
                                    const hinted = tool.annotations?.readOnlyHint === true;
                                    const marked = draft.readOnlyTools.includes(tool.name);
                                    return (
                                        <li
                                            key={tool.name}
                                            className="flex flex-wrap items-start gap-3 border-t border-line px-3.5 py-2.5 first:border-t-0"
                                        >
                                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                                <span className="flex flex-wrap items-center gap-2">
                                                    <code className="font-mono text-mono-sm font-semibold [overflow-wrap:anywhere]">
                                                        {tool.name}
                                                    </code>
                                                    <ToolRiskChip risk={risk} />
                                                </span>
                                                {tool.description !== '' && (
                                                    <span className="line-clamp-2 text-small text-muted-foreground">
                                                        {tool.description}
                                                    </span>
                                                )}
                                            </div>
                                            {!hinted && (
                                                <Checkbox
                                                    label={t('mcpServer.markReadOnly')}
                                                    checked={marked}
                                                    disabled={!canEdit}
                                                    onChange={(event) =>
                                                        set({
                                                            readOnlyTools: event.target.checked
                                                                ? [
                                                                      ...draft.readOnlyTools,
                                                                      tool.name,
                                                                  ]
                                                                : draft.readOnlyTools.filter(
                                                                      (one) => one !== tool.name,
                                                                  ),
                                                        })
                                                    }
                                                />
                                            )}
                                        </li>
                                    );
                                })}
                                {tools.length === 0 && (
                                    <li className="px-3.5 py-2.5 text-small text-muted-foreground">
                                        {t('mcp.noTools')}
                                    </li>
                                )}
                            </ul>
                        </>
                    )}
                </EditorSection>
            </div>

            <aside aria-label={t('mcpServer.rail')} className="flex min-w-0 flex-col gap-4">
                <RailCard title={t('skill.usedBy')}>
                    {usedBy.length > 0 ? (
                        <ul className="flex flex-col gap-2">
                            {usedBy.map(({ agent, attached }) => {
                                const count = allowedToolCount(attached, live);
                                return (
                                    <li key={agent.id} className="flex items-center gap-2">
                                        <Bot aria-hidden="true" className="size-4 text-warn-text" />
                                        <Link
                                            to="/agents/$agentId"
                                            params={{ agentId: agent.id }}
                                            className="text-link underline underline-offset-3"
                                        >
                                            {agent.name}
                                        </Link>
                                        <Badge>
                                            {attached.mode === 'all'
                                                ? t('mcpServer.filterAll')
                                                : t('mcpServer.toolCount', {
                                                      count: count ?? attached.tools.length,
                                                  })}
                                        </Badge>
                                    </li>
                                );
                            })}
                        </ul>
                    ) : (
                        <p className="text-small text-muted-foreground">
                            {t('mcpServer.usedByEmpty')}
                        </p>
                    )}
                </RailCard>
                {(template !== undefined || secretNames.length > 0) && (
                    <RailCard title={t('mcpTemplates.onTheWorker')}>
                        <div className="flex flex-col gap-2 text-small">
                            {secretNames.map((secret) => (
                                <span
                                    key={secret}
                                    className="flex min-w-0 items-center gap-1 rounded-box border border-line bg-surface py-0.5 pr-0.5 pl-2"
                                >
                                    <code className="min-w-0 flex-1 truncate font-mono text-mono-sm">
                                        landed secret set {secret}
                                    </code>
                                    <CopyButton
                                        text={`landed secret set ${secret}`}
                                        label={t('mcpTemplates.copyCommand')}
                                    />
                                </span>
                            ))}
                            {template !== undefined && template.prerequisites.length > 0 && (
                                <p className="text-text-2">
                                    {t('mcpTemplates.needs', {
                                        list: template.prerequisites
                                            .map((id) => MCP_PREREQUISITES[id].label)
                                            .join(', '),
                                    })}
                                </p>
                            )}
                            {template?.token && (
                                <a
                                    href={template.token.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-link underline underline-offset-3"
                                >
                                    {t('mcpTemplates.tokenLink')}
                                </a>
                            )}
                        </div>
                    </RailCard>
                )}
                <RailCard title={t('mcpServer.inRuns')}>
                    <p className="text-small text-text-2">
                        <Trans
                            t={t}
                            i18nKey="mcpServer.inRunsText"
                            values={{
                                all: `mcp__${saved.name}`,
                                one: mcpServerToolName(saved.name, tools[0]?.name ?? 'tool'),
                            }}
                            components={{ code: <Code /> }}
                        />
                    </p>
                </RailCard>
            </aside>
        </form>
    );
}
