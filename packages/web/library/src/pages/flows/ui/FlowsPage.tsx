import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { Block, SubPipelineBlock } from '@landed/contracts';
import {
    Badge,
    Button,
    Table,
    TableBody,
    TableCaption,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    TableRowLink,
} from '@landed/design-system';
import { useShownWorkspace } from '@landed/web-onboarding';
import { COMMON_NAMESPACE, LoadFailed, useApiClient, useDocumentTitle } from '@landed/web-shell';
import { Plus, Workflow, Wrench } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BlockIcon, blockQueries, subPipelineBlockCount } from '../../../entities/block';
import { NewFlowDialog } from '../../../features/create-block';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';

/** A project whose main map uses a flow. */
export interface FlowProject {
    readonly id: string;
    readonly name: string;
}

export interface FlowsPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
    /**
     * The projects whose main maps use a flow; undefined while unknown. The app passes the
     * pipeline package's.
     */
    readonly projectsUsing?: (flowId: string) => readonly FlowProject[] | undefined;
}

const isFlow = (block: Block): block is SubPipelineBlock => block.kind === 'subpipeline';

/**
 * `/flows`: the `h1` "Flows", what a flow is and "New flow" (for an Owner or an Admin), then
 * the workspace's flows: each one's name (the link to its map) and what it does, how many
 * blocks it has, inputs → outputs, where it is used — projects' main maps and other flows,
 * each linked —, whether agents may call it as a tool, and its version. Titled
 * "Flows – Landed".
 */
export function FlowsPage({ workspaceId, projectsUsing }: FlowsPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    useDocumentTitle(t('flows.title'));
    const api = useApiClient();
    const navigate = useNavigate();
    const workspace = useShownWorkspace();
    const canEdit = useCanEditLibrary();
    const reasonId = useId();
    const [creating, setCreating] = useState(false);
    const blocks = useQuery(blockQueries.list(api, workspaceId));
    const flows = blocks.data?.blocks.filter(isFlow);

    let content;
    if (flows && flows.length === 0) {
        content = (
            <div className="flex flex-col items-center gap-3 rounded-panel border border-dashed border-line-3 px-6 py-12 text-center">
                <BlockIcon look="subPipeline" size="lg" />
                <p className="text-h2">{t('flows.empty.heading')}</p>
                <p className="max-w-110 text-muted-foreground">{t('flows.empty.text')}</p>
            </div>
        );
    } else if (flows) {
        content = (
            <Table>
                <TableCaption hidden>
                    {t('flows.tableCaption', { workspace: workspace.name })}
                </TableCaption>
                <TableHeader>
                    <TableRow>
                        <TableHead className="w-[32%]">{t('flows.flow')}</TableHead>
                        <TableHead>{t('flows.blocks')}</TableHead>
                        <TableHead>{t('flows.inOut')}</TableHead>
                        <TableHead>{t('flows.usedIn')}</TableHead>
                        <TableHead>{t('flows.tool')}</TableHead>
                        <TableHead align="end">{t('flows.version')}</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {flows.map((flow) => (
                        <FlowRow
                            key={flow.id}
                            flow={flow}
                            holders={flows.filter(
                                (one) =>
                                    one.id !== flow.id &&
                                    one.graph.nodes.some(
                                        (node) => node.kind === 'block' && node.blockId === flow.id,
                                    ),
                            )}
                            projects={projectsUsing?.(flow.id)}
                        />
                    ))}
                </TableBody>
            </Table>
        );
    } else if (blocks.isError) {
        content = <LoadFailed onRetry={() => void blocks.refetch()} />;
    } else {
        content = (
            <div aria-busy="true" className="flex flex-col gap-2">
                <p className="sr-only">{tCommon('pending')}</p>
                <span aria-hidden="true" className="m-skel h-14 w-full rounded-box" />
                <span aria-hidden="true" className="m-skel h-14 w-full rounded-box" />
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex max-w-[44rem] min-w-0 flex-col gap-1">
                    <h1 className="text-h1 tracking-[-0.015em]">{t('flows.heading')}</h1>
                    <p className="text-muted-foreground">{t('flows.intro')}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {!canEdit && (
                        <p id={reasonId} className="max-w-60 text-small text-muted-foreground">
                            {t('readOnly')}
                        </p>
                    )}
                    <Button
                        type="button"
                        disabled={!canEdit}
                        aria-describedby={canEdit ? undefined : reasonId}
                        onClick={() => setCreating(true)}
                    >
                        <Plus aria-hidden="true" strokeWidth={2.2} className="size-3.5!" />
                        {t('flows.new')}
                    </Button>
                </div>
            </div>

            {content}

            <ul className="grid gap-3 min-[56.25rem]:grid-cols-3">
                {(['map', 'nest', 'tool'] as const).map((key) => (
                    <li
                        key={key}
                        className="flex flex-col gap-1.5 rounded-box border border-line px-4 py-3.5"
                    >
                        <h2 className="font-semibold">{t(`flows.how.${key}`)}</h2>
                        <p className="text-small text-text-2">{t(`flows.how.${key}Text`)}</p>
                    </li>
                ))}
            </ul>

            {canEdit && (
                <NewFlowDialog
                    workspaceId={workspaceId}
                    open={creating}
                    onOpenChange={setCreating}
                    onCreated={(flow) =>
                        void navigate({ to: '/flows/$flowId', params: { flowId: flow.id } })
                    }
                />
            )}
        </div>
    );
}

/**
 * One flow: its tile, name (the row's link) and what it does; its blocks; inputs → outputs
 * (Failed last); the projects' maps and flows that use it; "Tool" when agents may call it;
 * and its version.
 */
function FlowRow({
    flow,
    holders,
    projects,
}: {
    readonly flow: SubPipelineBlock;
    /** The flows whose maps hold it. */
    readonly holders: readonly SubPipelineBlock[];
    /** The projects whose main maps use it; undefined while unknown. */
    readonly projects: readonly FlowProject[] | undefined;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const inputs = flow.inputs.map(({ name }) => name).join(', ');
    const outputs = [...flow.outputs.map(({ label }) => label), t('block.failed')].join(' · ');
    const unused = projects !== undefined && projects.length === 0 && holders.length === 0;
    return (
        <TableRow>
            <TableCell>
                <span className="flex items-start gap-3">
                    <BlockIcon look="subPipeline" />
                    <span className="flex min-w-0 flex-col">
                        <TableRowLink asChild>
                            <Link to="/flows/$flowId" params={{ flowId: flow.id }}>
                                {flow.name}
                            </Link>
                        </TableRowLink>
                        {flow.description && (
                            <span className="line-clamp-2 text-small text-muted-foreground">
                                {flow.description}
                            </span>
                        )}
                    </span>
                </span>
            </TableCell>
            <TableCell label={t('flows.blocks')}>
                <span className="text-text-2">
                    {t('flows.blockCount', { count: subPipelineBlockCount(flow) })}
                </span>
            </TableCell>
            <TableCell label={t('flows.inOut')}>
                <span className="font-mono text-mono-sm">{inputs || '—'}</span>
                <span aria-hidden="true" className="text-muted-foreground">
                    {' → '}
                </span>
                <span className="sr-only">{t('blocks.gives')}</span>
                <span>{outputs}</span>
            </TableCell>
            <TableCell label={t('flows.usedIn')}>
                {unused ? (
                    <span className="text-muted-foreground">{t('flows.unused')}</span>
                ) : (
                    <ul className="flex flex-col gap-0.5">
                        {(projects ?? []).map((project) => (
                            <li key={project.id}>
                                <Link
                                    to="/projects/$projectId/pipelines"
                                    params={{ projectId: project.id }}
                                    className="text-small text-link underline underline-offset-3"
                                >
                                    {t('flows.mainMapOf', { name: project.name })}
                                </Link>
                            </li>
                        ))}
                        {holders.map((holder) => (
                            <li key={holder.id} className="flex items-center gap-1">
                                <Workflow
                                    aria-hidden="true"
                                    className="size-3 flex-none text-muted-foreground"
                                />
                                <Link
                                    to="/flows/$flowId"
                                    params={{ flowId: holder.id }}
                                    className="text-small text-link underline underline-offset-3"
                                >
                                    {t('flows.inFlow', { name: holder.name })}
                                </Link>
                            </li>
                        ))}
                        {projects === undefined && (
                            <li className="text-small text-muted-foreground">…</li>
                        )}
                    </ul>
                )}
            </TableCell>
            <TableCell label={t('flows.tool')}>
                {flow.usableAsTool ? (
                    <Badge variant="info" icon={<Wrench />}>
                        {t('blocks.toolBadge')}
                    </Badge>
                ) : (
                    <span className="text-muted-foreground">—</span>
                )}
            </TableCell>
            <TableCell label={t('flows.version')} align="end">
                <span className="font-mono text-mono-sm text-text-2">
                    {t('block.version', { version: flow.version })}
                </span>
            </TableCell>
        </TableRow>
    );
}
