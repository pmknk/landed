import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
    ForgetWorkerMcpServersResult,
    LibraryErrorCode,
    WORKER_MCP_FORGET_AFTER_DAYS,
    WorkerMcpServerItem,
    isWorkerMcpServerGone,
    mcpTemplateOf,
    workerMcpHostsText,
    workerMcpOverallStatus,
    type Agent,
    type WorkerMcpHost,
} from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    AlertTitle,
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
} from '@landed/design-system';
import { ApiError, useAnnounce, useApiClient } from '@landed/web-shell';
import { KeyRound, RefreshCw, Server, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    MCP_SERVER_QUERY_ROOT,
    McpServerIcon,
    McpStatusChip,
    ToolRiskChip,
    mcpServersPath,
    toolRiskOf,
} from '../../../entities/mcp-server';
import { memoryTimeAgo } from '../../../entities/memory';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

/** What "Set up with an API token…" opens: the matching template (if any), and a name. */
export interface TokenSetUp {
    readonly templateId: string | null;
    readonly serverName: string;
}

export interface WorkerMcpServersSectionProps {
    readonly workspaceId: string;
    readonly servers: readonly WorkerMcpServerItem[];
    readonly agents: readonly Agent[];
    readonly canEdit: boolean;
    /** Opens the new server dialog at a template (or its gallery), its name prefilled. */
    readonly onSetUpWithToken: (setUp: TokenSetUp) => void;
}

/**
 * "From workers": the MCP servers Claude Code itself has on the workers' machines (`claude mcp
 * add`), as the workers report them — names, scopes, each worker's status and its own tools;
 * their commands, URLs and keys stay on the machines. Each worker that has a server is a row
 * with its status chip, as Claude Code itself reports it there where it answered (connected
 * with N tools, needs sign-in, failed: why, checking), when it was checked and its tools (or
 * those a real run saw). A server Claude Code says needs authentication gets an explainer (sign
 * in with `claude` → /mcp on that machine) and "Set up with an API token…" (the matching
 * template). Off for agents until an Owner or an Admin enables one (a confirm says it is code
 * Landed does not know, and warns when it is not connected); "Re-check" asks its workers to
 * check it again; "Refresh" asks every worker to read its config again and check every server.
 * Servers no worker reports any more are folded away under "Not on any worker", each with
 * "Forget" (and "Forget all"): Landed's record only, nothing on a worker changes.
 */
/**
 * When the list is read again after a person asked workers for something (Refresh, Re-check):
 * workers hear of it at once and answer within seconds, or longer while a server starts.
 */
const FOLLOW_UP_SECONDS = [1, 2, 3, 4, 6, 8, 10, 13, 16, 20, 25, 30, 40, 50, 60];

/** Runs `read` at each `FOLLOW_UP_SECONDS` after `start()`; the timers end with the component. */
function useFollowUps(read: () => void): () => void {
    const latest = useRef(read);
    latest.current = read;
    const timers = useRef<number[]>([]);
    useEffect(
        () => () => {
            for (const timer of timers.current) window.clearTimeout(timer);
            timers.current = [];
        },
        [],
    );
    return useCallback(() => {
        for (const timer of timers.current) window.clearTimeout(timer);
        timers.current = FOLLOW_UP_SECONDS.map((seconds) =>
            window.setTimeout(() => latest.current(), seconds * 1000),
        );
    }, []);
}

export function WorkerMcpServersSection({
    workspaceId,
    servers,
    agents,
    canEdit,
    onSetUpWithToken,
}: WorkerMcpServersSectionProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const queryClient = useQueryClient();
    const invalidate = () => queryClient.invalidateQueries({ queryKey: MCP_SERVER_QUERY_ROOT });
    const present = servers.filter((server) => !isWorkerMcpServerGone(server));
    const gone = servers.filter(isWorkerMcpServerGone);
    const followUp = useFollowUps(() => void invalidate());
    const refresh = useMutation({
        mutationFn: () => api.post(`${mcpServersPath(workspaceId)}/from-workers/refresh`, {}),
        onSuccess: () => {
            void invalidate();
            followUp();
        },
    });

    return (
        <section
            aria-labelledby="from-workers-heading"
            id="from-workers"
            className="flex flex-col gap-3"
        >
            <div className="flex flex-wrap items-end gap-3">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <h2 id="from-workers-heading" className="text-h2">
                        {t('workerMcp.heading')}
                    </h2>
                    <p className="max-w-[46rem] text-small text-muted-foreground">
                        {t('workerMcp.intro')}
                    </p>
                </div>
                {canEdit && (
                    <Button
                        type="button"
                        variant="secondary"
                        loading={refresh.isPending}
                        onClick={() => refresh.mutate()}
                    >
                        <RefreshCw aria-hidden="true" className="size-3.5!" />
                        {refresh.isSuccess ? t('workerMcp.refreshAsked') : t('workerMcp.refresh')}
                    </Button>
                )}
            </div>
            {present.length === 0 ? (
                <p className="rounded-panel border border-dashed border-line-3 p-4 text-small text-muted-foreground">
                    {t('workerMcp.empty')}
                </p>
            ) : (
                <ul className="flex flex-col divide-y divide-line rounded-panel border border-line bg-background">
                    {present.map((server) => (
                        <li key={server.id}>
                            <WorkerServerRow
                                workspaceId={workspaceId}
                                server={server}
                                usedBy={agents.filter((agent) =>
                                    agent.mcpServers.some(({ serverId }) => serverId === server.id),
                                )}
                                canEdit={canEdit}
                                onChanged={() => void invalidate()}
                                onSetUpWithToken={onSetUpWithToken}
                            />
                        </li>
                    ))}
                </ul>
            )}
            {gone.length > 0 && (
                <GoneServers
                    workspaceId={workspaceId}
                    servers={gone}
                    agents={agents}
                    canEdit={canEdit}
                    onChanged={() => void invalidate()}
                />
            )}
        </section>
    );
}

/**
 * The servers no worker reports any more, folded: name, when it was last seen, whether it is
 * on for agents and who uses it, with "Forget" each and "Forget all" (Owner or Admin).
 */
function GoneServers({
    workspaceId,
    servers,
    agents,
    canEdit,
    onChanged,
}: {
    readonly workspaceId: string;
    readonly servers: readonly WorkerMcpServerItem[];
    readonly agents: readonly Agent[];
    readonly canEdit: boolean;
    readonly onChanged: () => void;
}) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const [problem, setProblem] = useState<string | null>(null);
    const base = `${mcpServersPath(workspaceId)}/from-workers`;
    const forgetAll = useMutation({
        mutationFn: () => api.post(`${base}/forget-gone`, {}, ForgetWorkerMcpServersResult),
        onSuccess: (result) => {
            setProblem(
                result.keptInUse > 0
                    ? t('workerMcp.gone.keptInUse', { count: result.keptInUse })
                    : null,
            );
            announce(t('workerMcp.gone.forgotten', { count: result.forgotten }), {
                snackbar: 'ok',
            });
            onChanged();
        },
        onError: () => setProblem(t('workerMcp.gone.failed')),
    });
    const forget = useMutation({
        mutationFn: (server: WorkerMcpServerItem) =>
            api.delete(`${base}/${encodeURIComponent(server.id)}`),
        onSuccess: () => {
            setProblem(null);
            announce(t('workerMcp.gone.forgotten', { count: 1 }), { snackbar: 'ok' });
            onChanged();
        },
        onError: (error, server) =>
            setProblem(
                error instanceof ApiError &&
                    error.code === LibraryErrorCode.enum.WorkerMcpServerInUse
                    ? t('workerMcp.gone.inUse', {
                          names: agents
                              .filter((agent) =>
                                  agent.mcpServers.some(({ serverId }) => serverId === server.id),
                              )
                              .map(({ name }) => name)
                              .join(', '),
                      })
                    : t('workerMcp.gone.failed'),
            ),
    });
    return (
        <details className="group rounded-panel border border-line bg-background">
            <summary className="cursor-pointer px-4 py-3 text-small font-semibold text-text-2">
                {t('workerMcp.gone.heading', { count: servers.length })}
            </summary>
            <div className="flex flex-col gap-3 border-t border-line px-4 py-3">
                <div className="flex flex-wrap items-start gap-3">
                    <p className="min-w-0 flex-1 text-small text-muted-foreground">
                        {t('workerMcp.gone.text', { days: WORKER_MCP_FORGET_AFTER_DAYS })}
                    </p>
                    {canEdit && (
                        <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            loading={forgetAll.isPending}
                            onClick={() => forgetAll.mutate()}
                        >
                            <Trash2 aria-hidden="true" className="size-3.5!" />
                            {t('workerMcp.gone.forgetAll')}
                        </Button>
                    )}
                </div>
                {problem !== null && (
                    <p role="alert" className="text-small text-err-text">
                        {problem}
                    </p>
                )}
                <ul className="flex flex-col divide-y divide-line rounded-box border border-line">
                    {servers.map((server) => {
                        const usedBy = agents.filter((agent) =>
                            agent.mcpServers.some(({ serverId }) => serverId === server.id),
                        );
                        return (
                            <li
                                key={server.id}
                                className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2"
                            >
                                <span className="font-mono text-small font-semibold">
                                    {server.name}
                                </span>
                                <span className="min-w-0 flex-1 text-small text-muted-foreground">
                                    {t('workerMcp.lastSeen', {
                                        when: memoryTimeAgo(server.lastSeenAt, i18n.language),
                                    })}
                                    {usedBy.length > 0
                                        ? ` · ${t('mcpServers.usedBy', {
                                              count: usedBy.length,
                                              names: usedBy.map(({ name }) => name).join(', '),
                                          })}`
                                        : ''}
                                </span>
                                {server.enabled && (
                                    <Badge variant="ok">{t('workerMcp.enabled')}</Badge>
                                )}
                                {canEdit && (
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        aria-label={t('workerMcp.gone.forgetNamed', {
                                            name: server.name,
                                        })}
                                        loading={
                                            forget.isPending && forget.variables?.id === server.id
                                        }
                                        onClick={() => forget.mutate(server)}
                                    >
                                        {t('workerMcp.gone.forget')}
                                    </Button>
                                )}
                            </li>
                        );
                    })}
                </ul>
            </div>
        </details>
    );
}

function WorkerServerRow({
    workspaceId,
    server,
    usedBy,
    canEdit,
    onChanged,
    onSetUpWithToken,
}: {
    readonly workspaceId: string;
    readonly server: WorkerMcpServerItem;
    readonly usedBy: readonly Agent[];
    readonly canEdit: boolean;
    readonly onChanged: () => void;
    readonly onSetUpWithToken: (setUp: TokenSetUp) => void;
}) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const [confirming, setConfirming] = useState(false);
    const [asked, setAsked] = useState(false);
    const path = `${mcpServersPath(workspaceId)}/from-workers/${encodeURIComponent(server.id)}`;
    const setEnabled = useMutation({
        mutationFn: (enabled: boolean) =>
            api.put(`${path}/enabled`, { enabled }, WorkerMcpServerItem),
        onSuccess: () => {
            setConfirming(false);
            onChanged();
        },
    });
    const followUp = useFollowUps(onChanged);
    const recheck = useMutation({
        mutationFn: () => api.post(`${path}/list-tools`, {}),
        onSuccess: () => {
            setAsked(true);
            onChanged();
            followUp();
        },
    });
    const gone = server.hosts.length === 0;
    const overall = workerMcpOverallStatus(server.hosts);
    const signInHosts = server.hosts.filter(({ status }) => status === 'needsSignIn');
    const template =
        mcpTemplateOf(
            signInHosts.find(({ suggestedTemplate }) => suggestedTemplate !== null)
                ?.suggestedTemplate ?? null,
        ) ?? null;
    const readyTemplate =
        template === null
            ? null
            : template.support === 'ready'
              ? template
              : (mcpTemplateOf(template.alternative ?? null) ?? null);
    return (
        <div className="flex flex-col gap-3 px-4 py-3">
            <div className="flex flex-wrap items-center gap-3">
                <McpServerIcon />
                <div className="flex min-w-0 flex-1 flex-col">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-mono font-semibold">{server.name}</span>
                        <span className="text-small text-text-2">
                            {gone
                                ? t('workerMcp.onNoWorker')
                                : t('workerMcp.on', { on: workerMcpHostsText(server.hosts) })}
                        </span>
                    </span>
                    <span className="text-small text-muted-foreground">
                        {t('workerMcp.lastSeen', {
                            when: memoryTimeAgo(server.lastSeenAt, i18n.language),
                        })}
                        {server.enabled && server.enabledBy !== null && server.enabledAt !== null
                            ? ` · ${t('workerMcp.enabledBy', {
                                  name: server.enabledBy,
                                  when: memoryTimeAgo(server.enabledAt, i18n.language),
                              })}`
                            : ''}
                        {usedBy.length > 0
                            ? ` · ${t('mcpServers.usedBy', {
                                  count: usedBy.length,
                                  names: usedBy.map(({ name }) => name).join(', '),
                              })}`
                            : ''}
                    </span>
                </div>
                <span className="flex flex-wrap items-center gap-1.5">
                    {[...new Set(server.hosts.map(({ transport }) => transport))].map((one) => (
                        <Badge key={one}>
                            <Server aria-hidden="true" className="size-3" />
                            {one}
                        </Badge>
                    ))}
                    <Badge variant={server.enabled ? 'ok' : 'neutral'}>
                        {server.enabled ? t('workerMcp.enabled') : t('workerMcp.notEnabled')}
                    </Badge>
                </span>
                {canEdit && (
                    <span className="flex flex-wrap items-center gap-2">
                        <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={gone}
                            loading={recheck.isPending}
                            onClick={() => recheck.mutate()}
                        >
                            <RefreshCw aria-hidden="true" className="size-3.5!" />
                            {asked && server.hosts.some(({ checking }) => checking)
                                ? t('workerMcp.recheckAsked')
                                : t('workerMcp.recheck')}
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            loading={setEnabled.isPending && !confirming}
                            onClick={() =>
                                server.enabled ? setEnabled.mutate(false) : setConfirming(true)
                            }
                        >
                            {server.enabled ? t('workerMcp.disable') : t('workerMcp.enable')}
                        </Button>
                    </span>
                )}
            </div>
            {!gone && (
                <ul
                    aria-label={t('workerMcp.perWorker', { name: server.name })}
                    className="flex flex-col divide-y divide-line rounded-box border border-line"
                >
                    {server.hosts.map((host) => (
                        <li key={`${host.workerId}-${host.scope}`}>
                            <HostRow
                                host={host}
                                serverName={server.name}
                                readOnlyTools={server.readOnlyTools}
                                onSetUpWithToken={
                                    canEdit
                                        ? () =>
                                              onSetUpWithToken({
                                                  templateId: readyTemplateFor(host),
                                                  serverName: server.name,
                                              })
                                        : null
                                }
                            />
                        </li>
                    ))}
                </ul>
            )}
            {signInHosts.length > 0 && (
                <Alert variant="warn">
                    <AlertTitle>{t('workerMcp.signIn.title', { name: server.name })}</AlertTitle>
                    <AlertDescription className="flex flex-col items-start gap-2">
                        <span>{t('workerMcp.signIn.text', { name: server.name })}</span>
                        {signInHosts.map((host) => (
                            <span key={`${host.workerId}-${host.scope}`} className="text-small">
                                {t(`workerMcp.signIn.state.${host.signIn ?? 'unknown'}`, {
                                    worker: host.workerName,
                                })}
                            </span>
                        ))}
                        {canEdit && (
                            <Button
                                type="button"
                                size="sm"
                                onClick={() =>
                                    onSetUpWithToken({
                                        templateId: readyTemplate?.id ?? null,
                                        serverName: server.name,
                                    })
                                }
                            >
                                <KeyRound aria-hidden="true" className="size-3.5!" />
                                {readyTemplate === null
                                    ? t('workerMcp.signIn.setUp')
                                    : t('workerMcp.signIn.setUpWith', {
                                          template: readyTemplate.name,
                                      })}
                            </Button>
                        )}
                    </AlertDescription>
                </Alert>
            )}
            <AlertDialog open={confirming} onOpenChange={setConfirming}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('workerMcp.confirmTitle', { name: server.name })}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {t('workerMcp.confirmText', {
                                name: server.name,
                                on: workerMcpHostsText(server.hosts) || t('workerMcp.noWorker'),
                            })}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    {overall !== 'connected' && (
                        <Alert variant="warn">
                            <AlertDescription>
                                {t(`workerMcp.confirmNotConnected.${overall}`, {
                                    name: server.name,
                                })}
                            </AlertDescription>
                        </Alert>
                    )}
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                        <AlertDialogAction
                            loading={setEnabled.isPending}
                            onClick={(event) => {
                                event.preventDefault();
                                setEnabled.mutate(true);
                            }}
                        >
                            {overall === 'connected'
                                ? t('workerMcp.enable')
                                : t('workerMcp.enableAnyway')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

/** The ready template (or its ready alternative) a host's URL matched; null when none. */
function readyTemplateFor(host: WorkerMcpHost): string | null {
    const template = mcpTemplateOf(host.suggestedTemplate ?? null) ?? null;
    if (template === null) return null;
    return template.support === 'ready'
        ? template.id
        : (mcpTemplateOf(template.alternative ?? null)?.id ?? null);
}

/**
 * One worker that has the server: its own status (as Claude Code reports it there, where it
 * answered), when it was checked, and its own tools — or the tools a real run there saw, for a
 * server that signs in through Claude Code, with a note on renewing that sign-in.
 */
function HostRow({
    host,
    serverName,
    readOnlyTools,
    onSetUpWithToken,
}: {
    readonly host: WorkerMcpHost;
    readonly serverName: string;
    readonly readOnlyTools: readonly string[];
    readonly onSetUpWithToken: (() => void) | null;
}) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    const status = host.checking && host.status === 'unchecked' ? 'checking' : host.status;
    const connected = host.status === 'connected';
    const runTools = host.tools === null && connected ? host.runTools : null;
    const oauth = connected && host.signIn !== null;
    return (
        <div className="flex flex-col gap-1.5 px-3 py-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="min-w-0 flex-1 text-small">
                    <span className="font-semibold">{host.workerName}</span>{' '}
                    <span className="text-muted-foreground">({host.scope})</span>
                </span>
                <McpStatusChip
                    status={status}
                    toolCount={host.toolCount ?? runTools?.length ?? null}
                    toolsFromRun={runTools !== null}
                    reason={host.statusReason}
                    source={host.statusSource}
                />
                {host.checking && host.status !== 'unchecked' && (
                    <McpStatusChip status="checking" />
                )}
                <span className="text-caption text-muted-foreground">
                    {host.checkedAt === null
                        ? t('workerMcp.neverChecked')
                        : t('workerMcp.checked', {
                              when: memoryTimeAgo(host.checkedAt, i18n.language),
                          })}
                </span>
            </div>
            {/* A long reason is cut in the chip: the whole of it goes below. */}
            {host.status === 'failed' &&
                host.statusReason !== null &&
                host.statusReason.length > 40 && (
                    <p className="text-small text-err-text">{host.statusReason}</p>
                )}
            {oauth && (
                <p className="flex flex-wrap items-baseline gap-x-2 text-small text-muted-foreground">
                    <span>
                        {t('workerMcp.oauthNote', { worker: host.workerName, name: serverName })}
                    </span>
                    {onSetUpWithToken !== null && (
                        <button
                            type="button"
                            className="text-small text-link underline-offset-2 hover:underline focus-visible:shadow-focus focus-visible:outline-none"
                            onClick={onSetUpWithToken}
                        >
                            {t('workerMcp.setUpTokenLink')}
                        </button>
                    )}
                </p>
            )}
            {connected && host.tools === null && runTools === null && (
                <p className="text-small text-muted-foreground">{t('workerMcp.toolsNotListed')}</p>
            )}
            {connected &&
                (host.tools ?? runTools) !== null &&
                (host.tools?.length ?? runTools?.length ?? 0) > 0 && (
                    <details className="text-small">
                        <summary className="cursor-pointer text-text-2">
                            {host.tools !== null
                                ? t('workerMcp.toolsOn', {
                                      count: host.tools.length,
                                      worker: host.workerName,
                                  })
                                : t('workerMcp.toolsSeenOn', {
                                      count: runTools?.length ?? 0,
                                      worker: host.workerName,
                                  })}
                        </summary>
                        <ul className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                            {host.tools !== null
                                ? host.tools.map((tool) => (
                                      <li
                                          key={tool.name}
                                          className="flex flex-wrap items-center gap-2"
                                      >
                                          <span className="font-mono text-mono-sm">
                                              {tool.name}
                                          </span>
                                          <ToolRiskChip risk={toolRiskOf(tool, readOnlyTools)} />
                                      </li>
                                  ))
                                : (runTools ?? []).map((name) => (
                                      <li key={name} className="font-mono text-mono-sm">
                                          {name}
                                      </li>
                                  ))}
                        </ul>
                    </details>
                )}
        </div>
    );
}
