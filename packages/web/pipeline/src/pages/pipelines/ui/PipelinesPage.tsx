import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
    PipelineErrorCode,
    TicketList,
    PipelineNodeKind,
    type Block,
    type Pipeline,
    type Project,
} from '@landed/contracts';
import {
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
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@landed/design-system';
import { blockQueries } from '@landed/web-library';
import { repositoryQueries } from '@landed/web-projects';
import {
    ApiError,
    COMMON_NAMESPACE,
    LoadFailed,
    useAnnounce,
    useApiClient,
} from '@landed/web-shell';
import { Copy, Ellipsis, Map as MapIcon, Pencil, Plus, Star, Trash2, Workflow } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    PipelineIcon,
    PipelineMiniMap,
    mapLabelOf,
    pipelineQueries,
} from '../../../entities/pipeline';
import {
    useCreatePipeline,
    useDeletePipeline,
    useSetDefaultPipeline,
    useUpdatePipeline,
} from '../../../features/manage-pipelines';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import { useCanEditPipeline } from '../../../shared/lib/useCanEditPipeline';
import { PickRulesPanel } from './PickRulesPanel';
import { PipelineDetailsDialog, type PipelineDetailsValue } from './PipelineDetailsDialog';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface PipelinesPageProps {
    readonly workspaceId: string;
    readonly projectId: string;
}

/** What one card's menu or the header asks to open. */
type Opened =
    | { readonly kind: 'new'; readonly copyOf: string | null }
    | { readonly kind: 'rename'; readonly pipeline: Pipeline }
    | { readonly kind: 'delete'; readonly pipeline: Pipeline }
    | null;

/**
 * A project's Pipelines page: each pipeline as a card — its icon, name, "Default", what it is
 * for, its map drawn small, "Open map" and a menu (Rename, Duplicate, Set as default, Delete) —,
 * how it starts and how many tickets ran on it in the last 30 days; "New pipeline" (empty, or a
 * copy). Beside them, "Which pipeline a new ticket gets" (the pick rules) and the flows the
 * pipelines share. Owners and Admins change them; Members read them.
 */
export function PipelinesPage({ workspaceId, projectId }: PipelinesPageProps) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const navigate = useNavigate();
    const canEdit = useCanEditPipeline();
    const list = useQuery(pipelineQueries.list(api, workspaceId, projectId));
    const project = useQuery(pipelineQueries.project(api, workspaceId, projectId));
    const repositories = useQuery(repositoryQueries.list(api, workspaceId));
    const blocks = useQuery(blockQueries.list(api, workspaceId));
    const tickets = useQuery({
        queryKey: ['tickets', 'list', workspaceId, projectId, 'pipelines-page'],
        queryFn: ({ signal }) =>
            api.get(
                `/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/tickets`,
                TicketList,
                { signal },
            ),
    });
    const create = useCreatePipeline(workspaceId, projectId);
    const update = useUpdatePipeline(workspaceId, projectId);
    const remove = useDeletePipeline(workspaceId, projectId);
    const setDefault = useSetDefaultPipeline(workspaceId, projectId);
    const [opened, setOpened] = useState<Opened>(null);
    const headingId = useId();

    if (list.isError || project.isError) {
        return (
            <LoadFailed
                onRetry={() => {
                    void list.refetch();
                    void project.refetch();
                }}
            />
        );
    }
    if (!list.data || !project.data) {
        return (
            <div aria-busy="true" className="flex flex-col gap-4">
                <p className="sr-only">{tCommon('pending')}</p>
                <span aria-hidden="true" className="m-skel h-12 w-96 rounded-box" />
                <span aria-hidden="true" className="m-skel h-72 w-full rounded-panel" />
            </div>
        );
    }
    const pipelines = list.data.pipelines;
    const since = Date.now() - 30 * DAY_MS;
    const recent = (tickets.data?.tickets ?? []).filter(
        ({ createdAt }) => new Date(createdAt).getTime() >= since,
    );
    const runsOf = (pipeline: Pipeline): number | null =>
        tickets.data ? recent.filter(({ pipelineId }) => pipelineId === pipeline.id).length : null;

    const submitDetails = (value: PipelineDetailsValue) => {
        if (opened?.kind === 'new') {
            create.mutate(value, {
                onSuccess: (made) => {
                    setOpened(null);
                    announce(t('pipelines.created', { name: made.name }), { snackbar: 'ok' });
                    void navigate({
                        to: '/projects/$projectId/pipelines/$pipelineId',
                        params: { projectId, pipelineId: made.id },
                    });
                },
                onError: () => announce(t('pipelines.failed'), { snackbar: 'err' }),
            });
        } else if (opened?.kind === 'rename') {
            update.mutate(
                {
                    pipelineId: opened.pipeline.id,
                    name: value.name,
                    description: value.description,
                    color: value.color,
                },
                {
                    onSuccess: () => {
                        setOpened(null);
                        announce(t('pipelines.renamed'), { snackbar: 'ok' });
                    },
                    onError: () => announce(t('pipelines.failed'), { snackbar: 'err' }),
                },
            );
        }
    };

    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex max-w-[44rem] min-w-0 flex-col gap-0.5">
                    <h2 id={headingId} className="text-h2">
                        {t('pipelines.heading')}
                    </h2>
                    <p className="text-muted-foreground">
                        {canEdit ? t('pipelines.intro') : t('readOnly')}
                    </p>
                </div>
                {canEdit && (
                    <Button type="button" onClick={() => setOpened({ kind: 'new', copyOf: null })}>
                        <Plus aria-hidden="true" strokeWidth={2.2} className="size-3.5!" />
                        {t('pipelines.new')}
                    </Button>
                )}
            </div>
            <div className="grid items-start gap-5 min-[72rem]:grid-cols-[minmax(0,1fr)_22rem]">
                <ul
                    className="grid gap-4 min-[90rem]:grid-cols-2"
                    aria-label={t('pipelines.listLabel')}
                >
                    {pipelines.map((pipeline) => (
                        <li key={pipeline.id}>
                            <PipelineCard
                                projectId={projectId}
                                pipeline={pipeline}
                                runs={runsOf(pipeline)}
                                canEdit={canEdit}
                                onRename={() => setOpened({ kind: 'rename', pipeline })}
                                onDuplicate={() => setOpened({ kind: 'new', copyOf: pipeline.id })}
                                onSetDefault={() =>
                                    setDefault.mutate(pipeline.id, {
                                        onSuccess: () =>
                                            announce(
                                                t('pipelines.nowDefault', { name: pipeline.name }),
                                                { snackbar: 'ok' },
                                            ),
                                        onError: () =>
                                            announce(t('pipelines.failed'), { snackbar: 'err' }),
                                    })
                                }
                                onDelete={() => setOpened({ kind: 'delete', pipeline })}
                            />
                        </li>
                    ))}
                </ul>
                <div className="flex flex-col gap-4">
                    <PickRulesPanel
                        key={`${list.data.rulesVersion}-${pipelines.map(({ id }) => id).join()}`}
                        workspaceId={workspaceId}
                        project={project.data}
                        pipelines={pipelines}
                        rules={list.data.rules}
                        rulesVersion={list.data.rulesVersion}
                        repositoryKeys={keysOf(project.data, repositories.data?.repositories ?? [])}
                        canEdit={canEdit}
                    />
                    <SharedFlows pipelines={pipelines} blocks={blocks.data?.blocks ?? null} />
                </div>
            </div>
            <PipelineDetailsDialog
                open={opened?.kind === 'new' || opened?.kind === 'rename'}
                onOpenChange={(open) => {
                    if (!open) setOpened(null);
                }}
                mode={opened?.kind === 'rename' ? 'rename' : 'new'}
                initial={
                    opened?.kind === 'rename'
                        ? { ...opened.pipeline, copyOf: null }
                        : opened?.kind === 'new' && opened.copyOf !== null
                          ? {
                                name: t('pipelines.copyName', {
                                    name:
                                        pipelines.find(({ id }) => id === opened.copyOf)?.name ??
                                        '',
                                }).slice(0, 40),
                                description:
                                    pipelines.find(({ id }) => id === opened.copyOf)?.description ??
                                    '',
                                color:
                                    pipelines.find(({ id }) => id === opened.copyOf)?.color ??
                                    'blue',
                                copyOf: opened.copyOf,
                            }
                          : { name: '', description: '', color: 'violet', copyOf: null }
                }
                pipelines={pipelines}
                pending={create.isPending || update.isPending}
                onSubmit={submitDetails}
            />
            <AlertDialog
                open={opened?.kind === 'delete'}
                onOpenChange={(open) => {
                    if (!open) setOpened(null);
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('pipelines.deleteTitle', {
                                name: opened?.kind === 'delete' ? opened.pipeline.name : '',
                            })}
                        </AlertDialogTitle>
                        <AlertDialogDescription>{t('pipelines.deleteText')}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('pipelines.cancel')}</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            loading={remove.isPending}
                            onClick={(event) => {
                                event.preventDefault();
                                if (opened?.kind !== 'delete' || remove.isPending) return;
                                const { pipeline } = opened;
                                remove.mutate(pipeline.id, {
                                    onSuccess: () => {
                                        setOpened(null);
                                        announce(t('pipelines.deleted', { name: pipeline.name }), {
                                            snackbar: 'ok',
                                        });
                                    },
                                    onError: (error) => {
                                        const code = error instanceof ApiError ? error.code : null;
                                        announce(
                                            t(
                                                code === PipelineErrorCode.enum.PipelineInUse
                                                    ? 'pipelines.inUse'
                                                    : code ===
                                                        PipelineErrorCode.enum.PipelineIsDefault
                                                      ? 'pipelines.isDefault'
                                                      : 'pipelines.failed',
                                            ),
                                            { snackbar: 'err' },
                                        );
                                    },
                                });
                            }}
                        >
                            {t('pipelines.delete')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </section>
    );
}

/** The repository keys a rule may name: the project's first, then the workspace's others. */
function keysOf(
    project: Project,
    repositories: readonly { readonly id: string; readonly key: string }[],
): string[] {
    const own = project.repositoryIds.flatMap((id) =>
        repositories.filter((repository) => repository.id === id).map(({ key }) => key),
    );
    return [...new Set([...own, ...repositories.map(({ key }) => key)])];
}

/** One pipeline's card. */
function PipelineCard({
    projectId,
    pipeline,
    runs,
    canEdit,
    onRename,
    onDuplicate,
    onSetDefault,
    onDelete,
}: {
    readonly projectId: string;
    readonly pipeline: Pipeline;
    /** Tickets that started on it in the last 30 days; null while unknown. */
    readonly runs: number | null;
    readonly canEdit: boolean;
    readonly onRename: () => void;
    readonly onDuplicate: () => void;
    readonly onSetDefault: () => void;
    readonly onDelete: () => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const headingId = useId();
    const triggerRef = useRef<HTMLButtonElement>(null);
    const chosen = useRef<(() => void) | null>(null);
    const blockCount = (pipeline.graph?.nodes ?? []).filter(
        ({ kind }) => kind !== PipelineNodeKind.enum.start && kind !== PipelineNodeKind.enum.done,
    ).length;
    const choose = (run: () => void) => () => {
        chosen.current = run;
    };
    return (
        <article
            aria-labelledby={headingId}
            className="flex h-full flex-col gap-3 rounded-panel border border-line bg-surface p-4"
        >
            <div className="flex items-start gap-3">
                <PipelineIcon pipeline={pipeline} size="lg" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                        <h3
                            id={headingId}
                            className="text-h3 font-semibold [overflow-wrap:anywhere]"
                        >
                            {pipeline.name}
                        </h3>
                        {pipeline.isDefault && (
                            <Badge variant="info">{t('pipelines.default')}</Badge>
                        )}
                    </div>
                    <p className="text-small text-muted-foreground">
                        {pipeline.description || t('pipelines.noDescription')}
                    </p>
                </div>
                {canEdit && (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                ref={triggerRef}
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={t('pipelines.actions', { name: pipeline.name })}
                            >
                                <Ellipsis aria-hidden="true" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                            align="end"
                            onCloseAutoFocus={(event) => {
                                const run = chosen.current;
                                if (run === null) return;
                                chosen.current = null;
                                event.preventDefault();
                                triggerRef.current?.focus();
                                run();
                            }}
                        >
                            <DropdownMenuGroup>
                                <DropdownMenuItem onSelect={choose(onRename)}>
                                    <Pencil aria-hidden="true" />
                                    {t('pipelines.rename')}
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={choose(onDuplicate)}>
                                    <Copy aria-hidden="true" />
                                    {t('pipelines.duplicate')}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    disabled={pipeline.isDefault}
                                    onSelect={choose(onSetDefault)}
                                >
                                    <Star aria-hidden="true" />
                                    {t('pipelines.setDefault')}
                                </DropdownMenuItem>
                            </DropdownMenuGroup>
                            <DropdownMenuSeparator />
                            <DropdownMenuGroup>
                                <DropdownMenuItem
                                    variant="destructive"
                                    disabled={pipeline.isDefault}
                                    onSelect={choose(onDelete)}
                                >
                                    <Trash2 aria-hidden="true" />
                                    {t('pipelines.delete')}
                                </DropdownMenuItem>
                            </DropdownMenuGroup>
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
            </div>
            <div className="overflow-hidden rounded-box border border-line bg-background px-2 py-2">
                <PipelineMiniMap
                    graph={pipeline.graph}
                    label={mapLabelOf(pipeline.name, pipeline.graph)}
                    className="h-28"
                />
            </div>
            <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 text-small text-text-2">
                <span>{t('pipelines.starts')}</span>
                <span>{t('pipelines.blocks', { count: blockCount })}</span>
                {runs !== null && <span>{t('pipelines.runs', { count: runs })}</span>}
                {pipeline.version === 0 && (
                    <span className="text-warn-text">{t('pipelines.notSaved')}</span>
                )}
                <span className="flex-1" />
                <Button asChild variant="secondary" size="sm">
                    <Link
                        to="/projects/$projectId/pipelines/$pipelineId"
                        params={{ projectId, pipelineId: pipeline.id }}
                        aria-label={t('pipelines.openMapOf', { name: pipeline.name })}
                    >
                        <MapIcon aria-hidden="true" className="size-3.5!" />
                        {t('pipelines.openMap')}
                    </Link>
                </Button>
            </div>
        </article>
    );
}

/** "Flows these pipelines share": the flows on the pipelines' maps, with how many use each. */
function SharedFlows({
    pipelines,
    blocks,
}: {
    readonly pipelines: readonly Pipeline[];
    readonly blocks: readonly Block[] | null;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const headingId = useId();
    if (blocks === null) return null;
    const flows = blocks
        .filter(({ kind }) => kind === 'subpipeline')
        .map((flow) => ({
            flow,
            count: pipelines.filter((pipeline) =>
                (pipeline.graph?.nodes ?? []).some(
                    (node) => node.kind === 'block' && node.blockId === flow.id,
                ),
            ).length,
        }))
        .filter(({ count }) => count > 0)
        .sort((a, b) => b.count - a.count || a.flow.name.localeCompare(b.flow.name));
    return (
        <section
            aria-labelledby={headingId}
            className="flex flex-col gap-2 rounded-panel border border-line bg-surface p-4"
        >
            <h3 id={headingId} className="font-semibold">
                {t('pipelines.flowsHeading')}
            </h3>
            {flows.length === 0 ? (
                <p className="text-small text-muted-foreground">{t('pipelines.noFlows')}</p>
            ) : (
                <ul className="flex flex-col gap-1.5">
                    {flows.map(({ flow, count }) => (
                        <li key={flow.id} className="flex items-center gap-2 text-small">
                            <Workflow
                                aria-hidden="true"
                                className="size-3.5 flex-none text-faint"
                            />
                            <Link
                                to="/flows/$flowId"
                                params={{ flowId: flow.id }}
                                className="min-w-0 truncate text-link underline underline-offset-3"
                            >
                                {flow.name}
                            </Link>
                            <span className="flex-1" />
                            <span className="text-muted-foreground">
                                {t('pipelines.flowUses', { count, total: pipelines.length })}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
