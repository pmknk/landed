import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
    LibraryErrorCode,
    looksLikeSecret,
    MAX_MEMORY_DESCRIPTION_LENGTH,
    memoryScopeKey,
    UpdateMemoryInput,
    type Memory,
    type MemoryUse,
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
    Button,
    Field,
    Input,
} from '@landed/design-system';
import {
    ApiError,
    COMMON_NAMESPACE,
    LoadFailed,
    TranslatedMarkdownEditor,
    useAnnounce,
    useApiClient,
    useDocumentTitle,
    usePageBreadcrumb,
} from '@landed/web-shell';
import { Check, Eye, EyeOff, GitPullRequestArrow, Trash2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    MemoryIcon,
    MemoryScopeSelect,
    MemoryStatusBadge,
    memoryQueries,
    memoryShortDate,
    memoryTimeAgo,
    ticketNumberOf,
    useMemoryMutations,
    useMemoryScopes,
} from '../../../entities/memory';
import { PromoteMemoryDialog } from '../../../features/promote-memory';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
import { ItemActionsMenu } from '../../../shared/ui/ItemActionsMenu';
import { RailCard } from '../../../shared/ui/RailCard';
import { TEXTAREA } from '../../../shared/ui/text-styles';

const NOT_FOUND = 404;
const CONFLICT = 409;
/** How many recent uses the Usage card lists. */
const SHOWN_USES = 5;

type Failure = 'invalid' | 'conflict' | 'nameTaken' | 'failed';

export interface MemoryEditorPageProps {
    readonly workspaceId: string;
    readonly memoryId: string;
}

/**
 * `/memory/$memoryId`: one memory's editor — its name, scope, description (what Claude reads
 * to decide whether to open it) and Markdown text — with where it came from, which tickets read
 * it, and Promote to rule…, Mark as outdated / current, Approve (a draft) and Delete. Only an
 * Owner or an Admin changes memories; a Member reads them, without those actions. Titled "<name> · Memory – Landed".
 */
export function MemoryEditorPage({ workspaceId, memoryId }: MemoryEditorPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const navigate = useNavigate();
    const [loadCount, setLoadCount] = useState(0);
    const memory = useQuery({
        ...memoryQueries.detail(api, workspaceId, memoryId),
        staleTime: Infinity,
    });
    const name = memory.data?.name;
    useDocumentTitle(name ? t('memory.title', { name }) : t('memories.title'));
    usePageBreadcrumb(
        name
            ? [
                  { label: tCommon('workspaceNav.memory'), to: '/memory' },
                  { label: name, to: `/memory/${memoryId}` },
              ]
            : undefined,
    );
    const back = () => void navigate({ to: '/memory' });

    if (memory.data) {
        return (
            <MemoryEditor
                key={`${memory.data.id}:${loadCount}`}
                workspaceId={workspaceId}
                memory={memory.data}
                onDeleted={back}
                onReload={() => {
                    void memory.refetch().then(() => setLoadCount((count) => count + 1));
                }}
            />
        );
    }
    if (memory.error instanceof ApiError && memory.error.status === NOT_FOUND) {
        return (
            <div className="flex flex-col items-start gap-3">
                <h1 className="text-h1">{tCommon('notFound.heading')}</h1>
                <p className="text-muted-foreground">{t('memory.notFound')}</p>
                <Button asChild variant="secondary">
                    <Link to="/memory">{t('memory.back')}</Link>
                </Button>
            </div>
        );
    }
    if (memory.isError) return <LoadFailed onRetry={() => void memory.refetch()} />;
    return (
        <div aria-busy="true" className="flex flex-col gap-4">
            <p className="sr-only">{tCommon('pending')}</p>
            <span aria-hidden="true" className="m-skel h-14 w-80 rounded-box" />
            <span aria-hidden="true" className="m-skel h-64 w-full rounded-box" />
        </div>
    );
}

interface MemoryEditorProps {
    readonly workspaceId: string;
    readonly memory: Memory;
    readonly onDeleted: () => void;
    readonly onReload: () => void;
}

function MemoryEditor({ workspaceId, memory, onDeleted, onReload }: MemoryEditorProps) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const titleId = useId();
    const canEdit = useCanEditLibrary();
    const scopes = useMemoryScopes(workspaceId);
    const { update, setStatus, remove } = useMemoryMutations(workspaceId);
    const uses = useQuery(memoryQueries.uses(api, workspaceId, memory.id));
    const [current, setCurrent] = useState(memory);
    const [name, setName] = useState(memory.name);
    const [scope, setScope] = useState(memoryScopeKey(memory.scope));
    const [description, setDescription] = useState(memory.description);
    const [body, setBody] = useState(memory.body);
    const [failure, setFailure] = useState<Failure | null>(null);
    const [deleteOpen, setDeleteOpen] = useState(false);
    const [promoteOpen, setPromoteOpen] = useState(false);
    const failureRef = useRef<HTMLDivElement>(null);
    const dirty =
        name !== current.name ||
        scope !== memoryScopeKey(current.scope) ||
        description !== current.description ||
        body !== current.body;
    const secret = looksLikeSecret(body) || looksLikeSecret(description);
    const locale = i18n.language;

    function reset(saved: Memory): void {
        setCurrent(saved);
        setName(saved.name);
        setScope(memoryScopeKey(saved.scope));
        setDescription(saved.description);
        setBody(saved.body);
    }

    function fail(next: Failure): void {
        setFailure(next);
        requestAnimationFrame(() => failureRef.current?.focus());
    }

    function failWith(error: unknown): void {
        if (!(error instanceof ApiError)) return fail('failed');
        if (error.code === LibraryErrorCode.enum.MemoryNameTaken) return fail('nameTaken');
        if (error.status === CONFLICT) return fail('conflict');
        fail('failed');
    }

    async function submit(): Promise<void> {
        if (update.isPending || !canEdit) return;
        setFailure(null);
        const input = UpdateMemoryInput.safeParse({
            name,
            description,
            body,
            scope: scopes.scopeOf(scope) ?? current.scope,
            version: current.version,
        });
        if (!input.success) return fail('invalid');
        try {
            const saved = await update.mutateAsync({ id: current.id, input: input.data });
            reset(saved);
            announce(
                secret
                    ? t('memory.savedWithSecret', { name: saved.name })
                    : t('memory.saved', { name: saved.name }),
                { snackbar: secret ? 'info' : 'ok' },
            );
        } catch (error) {
            failWith(error);
        }
    }

    async function changeStatus(status: Memory['status']): Promise<void> {
        setFailure(null);
        try {
            const saved = await setStatus.mutateAsync({ memory: current, status });
            setCurrent(saved);
            announce(t(`memory.statusSet.${status}`, { name: saved.name }), { snackbar: 'ok' });
        } catch (error) {
            failWith(error);
        }
    }

    const nameError =
        failure === 'nameTaken'
            ? t('memory.nameTaken')
            : failure === 'invalid' && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name.trim())
              ? t('memory.nameRule')
              : undefined;
    const descriptionError =
        failure === 'invalid' && description.trim() === ''
            ? t('memory.descriptionRule')
            : undefined;
    const subtitle =
        current.scope.kind === 'workspace'
            ? t('memory.kind.workspace')
            : current.scope.kind === 'project'
              ? t('memory.kind.project', { name: scopes.projectName(current.scope.projectId) })
              : t('memory.kind.repository', { name: current.scope.repositoryKey });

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
                <MemoryIcon size="lg" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <h1
                        id={titleId}
                        className="font-mono text-h2 font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]"
                    >
                        {current.name}
                    </h1>
                    <p className="text-small text-muted-foreground">{subtitle}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <MemoryStatusBadge status={current.status} />
                    {canEdit && current.status === 'draft' && (
                        <Button
                            type="button"
                            variant="secondary"
                            disabled={dirty}
                            loading={setStatus.isPending}
                            loadingLabel={t('memory.approving')}
                            onClick={() => void changeStatus('approved')}
                        >
                            <Check aria-hidden="true" className="size-3.5!" />
                            {t('memory.approve')}
                        </Button>
                    )}
                    {canEdit && (
                        <ItemActionsMenu
                            actions={[
                                {
                                    key: 'promote',
                                    label: t('memory.promote'),
                                    icon: <GitPullRequestArrow aria-hidden="true" />,
                                    onSelect: () => setPromoteOpen(true),
                                },
                                current.status === 'outdated'
                                    ? {
                                          key: 'current',
                                          label: t('memory.markCurrent'),
                                          icon: <Eye aria-hidden="true" />,
                                          disabled: dirty,
                                          onSelect: () => void changeStatus('approved'),
                                      }
                                    : {
                                          key: 'outdated',
                                          label: t('memory.markOutdated'),
                                          icon: <EyeOff aria-hidden="true" />,
                                          disabled: dirty,
                                          onSelect: () => void changeStatus('outdated'),
                                      },
                                {
                                    key: 'delete',
                                    label: t('memory.delete'),
                                    icon: <Trash2 aria-hidden="true" />,
                                    onSelect: () => setDeleteOpen(true),
                                    destructive: true,
                                },
                            ]}
                        />
                    )}
                    {canEdit && (
                        <Button
                            type="submit"
                            disabled={!dirty}
                            loading={update.isPending}
                            loadingLabel={t('memory.saving')}
                        >
                            {t('memory.save')}
                        </Button>
                    )}
                </div>
            </header>

            <div className="flex min-w-0 flex-col gap-5">
                {!canEdit && (
                    <Alert>
                        <AlertDescription>{t('memories.readOnly')}</AlertDescription>
                    </Alert>
                )}
                {failure !== null && (
                    <div ref={failureRef} tabIndex={-1} className="outline-none">
                        <Alert variant="err" role="alert">
                            <AlertDescription>
                                {failure === 'conflict' ? (
                                    <span className="flex flex-wrap items-center gap-2">
                                        {t('memory.conflict')}
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="secondary"
                                            onClick={onReload}
                                        >
                                            {t('memory.reload')}
                                        </Button>
                                    </span>
                                ) : (
                                    t(
                                        failure === 'nameTaken'
                                            ? 'memory.nameTaken'
                                            : failure === 'invalid'
                                              ? 'memory.invalid'
                                              : 'failed',
                                    )
                                )}
                            </AlertDescription>
                        </Alert>
                    </div>
                )}
                {current.status === 'draft' && current.conflict && (
                    <Alert variant="warn">
                        <AlertDescription>
                            {t(`memory.mayContradict.${current.conflict.reason}`, {
                                name: current.conflict.name,
                            })}{' '}
                            <Link
                                to="/memory/$memoryId"
                                params={{ memoryId: current.conflict.id }}
                                className="text-link underline underline-offset-3"
                            >
                                {t('memory.openOther', { name: current.conflict.name })}
                            </Link>
                        </AlertDescription>
                    </Alert>
                )}
                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_15rem]">
                    <Field label={t('memory.name')} error={nameError}>
                        <Input
                            value={name}
                            readOnly={!canEdit}
                            autoComplete="off"
                            spellCheck={false}
                            className="font-mono"
                            onChange={(event) => setName(event.target.value)}
                        />
                    </Field>
                    <MemoryScopeSelect
                        label={t('memory.scopeLabel')}
                        options={scopes.options}
                        value={scope}
                        onValueChange={setScope}
                        disabled={!canEdit}
                    />
                </div>
                <Field
                    label={t('memory.description')}
                    labelAction={
                        <span className="text-small text-muted-foreground tabular-nums">
                            {t('memory.counter', {
                                count: description.length,
                                max: MAX_MEMORY_DESCRIPTION_LENGTH,
                            })}
                        </span>
                    }
                    error={descriptionError}
                    description={t('memory.descriptionHint')}
                >
                    <textarea
                        className={TEXTAREA}
                        rows={2}
                        maxLength={MAX_MEMORY_DESCRIPTION_LENGTH}
                        value={description}
                        readOnly={!canEdit}
                        onChange={(event) => setDescription(event.target.value)}
                    />
                </Field>
                <Field label={t('memory.body')} description={t('memory.bodyHint')}>
                    <TranslatedMarkdownEditor
                        kind="memory-body"
                        defaultMode="write"
                        fieldLabel={t('memory.body')}
                        rows={18}
                        value={body}
                        readOnly={!canEdit}
                        onValueChange={setBody}
                    />
                </Field>
                {secret && (
                    <Alert variant="warn">
                        <AlertDescription>{t('memory.secretWarning')}</AlertDescription>
                    </Alert>
                )}
            </div>

            <aside aria-label={t('memory.rail')} className="flex min-w-0 flex-col gap-4">
                <RailCard title={t('memory.source')}>
                    <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-small">
                        <dt className="text-muted-foreground">{t('memory.from')}</dt>
                        <dd>
                            <SourceText memory={current} />
                        </dd>
                        {current.approvedAt && (
                            <>
                                <dt className="text-muted-foreground">{t('memory.approved')}</dt>
                                <dd>
                                    {[
                                        current.approvedByName,
                                        memoryShortDate(current.approvedAt, locale),
                                    ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                </dd>
                            </>
                        )}
                        {current.version > 1 && (
                            <>
                                <dt className="text-muted-foreground">{t('memory.changed')}</dt>
                                <dd>
                                    {[
                                        current.updatedByName,
                                        memoryShortDate(current.updatedAt, locale),
                                    ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                </dd>
                            </>
                        )}
                    </dl>
                </RailCard>
                <RailCard title={t('memory.usage')}>
                    {current.usage.tickets > 0 ? (
                        <p className="text-small">
                            <strong>{current.usage.tickets}</strong>{' '}
                            {t('memory.readBy', { count: current.usage.tickets })}
                            {current.usage.lastTicketKey && current.usage.lastProjectId && (
                                <>
                                    {' · '}
                                    {t('memory.last')}{' '}
                                    <TicketLink
                                        projectId={current.usage.lastProjectId}
                                        ticketKey={current.usage.lastTicketKey}
                                    />
                                    {current.usage.lastUsedAt &&
                                        `, ${memoryTimeAgo(current.usage.lastUsedAt, locale)}`}
                                </>
                            )}
                        </p>
                    ) : (
                        <p className="text-small text-muted-foreground">{t('memory.notUsed')}</p>
                    )}
                    {uses.data && uses.data.uses.length > 0 && (
                        <ul className="flex flex-col gap-1.5 text-small">
                            {latestPerTicket(uses.data.uses).map((use) => (
                                <li key={`${use.ticketId}:${use.at}`}>
                                    {use.ticketKey && use.projectId ? (
                                        <TicketLink
                                            projectId={use.projectId}
                                            ticketKey={use.ticketKey}
                                        />
                                    ) : (
                                        t('memory.testRun')
                                    )}{' '}
                                    <span className="text-muted-foreground">
                                        · <UseText use={use} />
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                </RailCard>
                {canEdit && (
                    <RailCard title={t('memory.makeRule')}>
                        <p className="text-small text-text-2">{t('memory.makeRuleText')}</p>
                        <div>
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => setPromoteOpen(true)}
                            >
                                <GitPullRequestArrow aria-hidden="true" className="size-3.5!" />
                                {t('memory.promote')}
                            </Button>
                        </div>
                    </RailCard>
                )}
            </aside>

            <PromoteMemoryDialog
                workspaceId={workspaceId}
                memory={{ ...current, body }}
                open={promoteOpen && canEdit}
                onOpenChange={setPromoteOpen}
            />
            <AlertDialog open={deleteOpen && canEdit} onOpenChange={setDeleteOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('memory.deleteTitle', { name: current.name })}
                        </AlertDialogTitle>
                        <AlertDialogDescription>{t('memory.deleteText')}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            loading={remove.isPending}
                            onClick={(event) => {
                                event.preventDefault();
                                remove.mutate(current.id, {
                                    onSuccess: () => {
                                        announce(t('memory.deleted', { name: current.name }), {
                                            snackbar: 'ok',
                                        });
                                        onDeleted();
                                    },
                                    onError: () => announce(t('failed'), { snackbar: 'err' }),
                                });
                            }}
                        >
                            {t('memory.delete')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </form>
    );
}

/** The newest use of each ticket, at most `SHOWN_USES`. */
function latestPerTicket(uses: readonly MemoryUse[]): MemoryUse[] {
    const seen = new Set<string>();
    const shown: MemoryUse[] = [];
    for (const use of uses) {
        const key = use.ticketId ?? `run:${use.at}`;
        if (seen.has(key)) continue;
        seen.add(key);
        shown.push(use);
        if (shown.length === SHOWN_USES) break;
    }
    return shown;
}

function UseText({ use }: { readonly use: MemoryUse }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const agent = use.agentName ?? use.nodeTitle ?? t('memory.anAgent');
    switch (use.how) {
        case 'pinned':
            return t('memory.how.pinned');
        case 'alwaysReads':
            return t('memory.how.alwaysReads', { agent });
        case 'opened':
            return t('memory.how.opened', { agent });
    }
}

function TicketLink({
    projectId,
    ticketKey,
}: {
    readonly projectId: string;
    readonly ticketKey: string;
}) {
    return (
        <Link
            to="/projects/$projectId/tickets/$ticketNumber"
            params={{ projectId, ticketNumber: ticketNumberOf(ticketKey) }}
            className="text-link underline underline-offset-3"
        >
            {ticketKey}
        </Link>
    );
}

function SourceText({ memory }: { readonly memory: Memory }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { source } = memory;
    if (source.ticketKey && source.projectId) {
        return (
            <>
                <TicketLink projectId={source.projectId} ticketKey={source.ticketKey} />
                {source.run !== null && ` · ${t('memory.run', { run: source.run })}`}
                {source.agentName && (
                    <span className="block text-muted-foreground">
                        {t('memory.savedBy', { agent: source.agentName })}
                    </span>
                )}
            </>
        );
    }
    return (
        <span>
            {source.agentName
                ? t('memory.savedBy', { agent: source.agentName })
                : (source.personName ?? '—')}
        </span>
    );
}
