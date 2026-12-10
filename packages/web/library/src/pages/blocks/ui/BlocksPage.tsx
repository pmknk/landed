import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { Agent, Block } from '@landed/contracts';
import {
    Badge,
    Button,
    SegmentedControl,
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
import { Plus, Wrench } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import { BlockIcon, blockQueries, blockSummary, type BlockLook } from '../../../entities/block';
import { NewBlockDialog } from '../../../features/create-block';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';

/** Which of the workspace's blocks are listed. */
const Filter = { All: 'all', Http: 'http', Script: 'script' } as const;
type Filter = (typeof Filter)[keyof typeof Filter];

/** The pieces every workspace has, drawn as read-only cards. */
const BUILT_IN: readonly { readonly key: string; readonly look: BlockLook }[] = [
    { key: 'agent', look: 'agent' },
    { key: 'person', look: 'person' },
    { key: 'condition', look: 'condition' },
    { key: 'subPipeline', look: 'subPipeline' },
];

export interface BlocksPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
    /**
     * How many projects' pipelines use a block; undefined while unknown. The app passes the
     * pipeline package's counts.
     */
    readonly pipelineCountOf?: (blockId: string) => number | undefined;
}

/**
 * `/blocks`: the `h1` "Blocks", what a block is and "New block" (for an Owner or an Admin);
 * the built-in blocks every workspace has (Agent, Ask a person, Condition, Sub-pipeline) as
 * read-only cards; then "Your blocks", filtered by kind (All, API, Script): each block's kind,
 * name (the link to its editor) and summary, inputs → outputs, whether agents may call it and
 * which do, and the pipelines it is used in; and how blocks are used. Titled "Blocks – Landed".
 */
export function BlocksPage({ workspaceId, pipelineCountOf }: BlocksPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    useDocumentTitle(t('blocks.title'));
    const api = useApiClient();
    const navigate = useNavigate();
    const workspace = useShownWorkspace();
    const canEdit = useCanEditLibrary();
    const reasonId = useId();
    const builtInId = useId();
    const yoursId = useId();
    const [filter, setFilter] = useState<Filter>(Filter.All);
    const [creating, setCreating] = useState(false);
    const blocks = useQuery(blockQueries.list(api, workspaceId));
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const list = blocks.data?.blocks;
    const shown = list?.filter((block) => filter === Filter.All || block.kind === filter);

    let content;
    if (list && list.length === 0) {
        content = (
            <div className="flex flex-col items-center gap-3 rounded-panel border border-dashed border-line-3 px-6 py-12 text-center">
                <BlockIcon look="http" size="lg" />
                <p className="text-h2">{t('blocks.empty.heading')}</p>
                <p className="max-w-110 text-muted-foreground">{t('blocks.empty.text')}</p>
            </div>
        );
    } else if (shown) {
        content = (
            <Table>
                <TableCaption hidden>
                    {t('blocks.tableCaption', { workspace: workspace.name })}
                </TableCaption>
                <TableHeader>
                    <TableRow>
                        <TableHead className="w-[38%]">{t('blocks.block')}</TableHead>
                        <TableHead>{t('blocks.inOut')}</TableHead>
                        <TableHead>{t('blocks.tool')}</TableHead>
                        <TableHead>{t('blocks.usedIn')}</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {shown.map((block) => (
                        <BlockRow
                            key={block.id}
                            block={block}
                            agents={agents.data?.agents ?? []}
                            pipelines={pipelineCountOf?.(block.id)}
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

    const count = (kind: Filter) =>
        list?.filter((block) => kind === Filter.All || block.kind === kind).length;

    return (
        <div className="flex flex-col gap-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex max-w-[44rem] min-w-0 flex-col gap-1">
                    <h1 className="text-h1 tracking-[-0.015em]">{t('blocks.heading')}</h1>
                    <p className="text-muted-foreground">{t('blocks.intro')}</p>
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
                        {t('blocks.new')}
                    </Button>
                </div>
            </div>

            <section aria-labelledby={builtInId} className="flex flex-col gap-3">
                <div className="flex flex-col gap-0.5">
                    <h2 id={builtInId} className="text-h2">
                        {t('blocks.builtIn')}
                    </h2>
                    <p className="text-small text-muted-foreground">{t('blocks.builtInText')}</p>
                </div>
                <ul className="grid gap-3 sm:grid-cols-2 min-[75rem]:grid-cols-4">
                    {BUILT_IN.map(({ key, look }) => (
                        <li
                            key={key}
                            className="flex flex-col gap-2.5 rounded-box border border-line bg-background px-4 py-3.5"
                        >
                            <div className="flex items-start justify-between gap-2">
                                <BlockIcon look={look} />
                                <Badge>
                                    {key === 'subPipeline'
                                        ? t('blocks.comesWithPipelines')
                                        : t('blocks.builtInBadge')}
                                </Badge>
                            </div>
                            <div className="flex flex-col gap-0.5">
                                <h3 className="font-semibold">
                                    {t(`blocks.builtIns.${key}.name`)}
                                </h3>
                                <p className="text-small text-muted-foreground">
                                    {t(`blocks.builtIns.${key}.text`)}
                                </p>
                            </div>
                            <p className="mt-auto font-mono text-mono-sm text-text-2">
                                {t(`blocks.builtIns.${key}.inOut`)}
                            </p>
                        </li>
                    ))}
                </ul>
            </section>

            <section aria-labelledby={yoursId} className="flex flex-col gap-3">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <h2 id={yoursId} className="text-h2">
                        {t('blocks.yours')}
                    </h2>
                    <SegmentedControl
                        legend={t('blocks.kind')}
                        legendHidden
                        value={filter}
                        onValueChange={(value) =>
                            setFilter(
                                value === Filter.Http
                                    ? Filter.Http
                                    : value === Filter.Script
                                      ? Filter.Script
                                      : Filter.All,
                            )
                        }
                        options={[
                            { value: Filter.All, label: t('blocks.all'), count: count(Filter.All) },
                            {
                                value: Filter.Http,
                                label: t('blocks.api'),
                                count: count(Filter.Http),
                            },
                            {
                                value: Filter.Script,
                                label: t('blocks.scripts'),
                                count: count(Filter.Script),
                            },
                        ]}
                    />
                </div>
                {content}
            </section>

            <ul className="grid gap-3 min-[56.25rem]:grid-cols-3">
                {(['map', 'tool', 'secrets'] as const).map((key) => (
                    <li
                        key={key}
                        className="flex flex-col gap-1.5 rounded-box border border-line px-4 py-3.5"
                    >
                        <h2 className="font-semibold">{t(`blocks.how.${key}`)}</h2>
                        <p className="text-small text-text-2">{t(`blocks.how.${key}Text`)}</p>
                    </li>
                ))}
            </ul>

            {canEdit && (
                <NewBlockDialog
                    workspaceId={workspaceId}
                    open={creating}
                    onOpenChange={setCreating}
                    onCreated={(block) =>
                        void navigate({ to: '/blocks/$blockId', params: { blockId: block.id } })
                    }
                />
            )}
        </div>
    );
}

/**
 * One block: its kind's tile and badge, its name (the row's link) and summary, inputs →
 * outputs (Failed last), "Tool" and the agents that call it, and the pipelines it is used in.
 */
function BlockRow({
    block,
    agents,
    pipelines,
}: {
    readonly block: Block;
    readonly agents: readonly Agent[];
    /** How many projects' pipelines use it; undefined while unknown. */
    readonly pipelines: number | undefined;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const usedBy = agents.filter((agent) => agent.tools.includes(block.id));
    const inputs = block.inputs.map(({ name }) => name).join(', ');
    const outputs = [...block.outputs.map(({ label }) => label), t('block.failed')].join(' · ');
    const summary = blockSummary(block);
    return (
        <TableRow>
            <TableCell>
                <span className="flex items-center gap-3">
                    <BlockIcon look={block.kind} />
                    <span className="flex min-w-0 flex-col">
                        <span className="flex flex-wrap items-center gap-2">
                            <TableRowLink asChild>
                                <Link to="/blocks/$blockId" params={{ blockId: block.id }}>
                                    {block.name}
                                </Link>
                            </TableRowLink>
                            <Badge variant={block.kind === 'http' ? 'ok' : 'neutral'}>
                                {block.kind === 'http' ? t('blocks.api') : t('blocks.script')}
                            </Badge>
                        </span>
                        {summary && (
                            <span className="line-clamp-1 font-mono text-mono-sm text-muted-foreground [overflow-wrap:anywhere]">
                                {summary}
                            </span>
                        )}
                    </span>
                </span>
            </TableCell>
            <TableCell label={t('blocks.inOut')}>
                <span className="font-mono text-mono-sm">{inputs || '—'}</span>
                <span aria-hidden="true" className="text-muted-foreground">
                    {' → '}
                </span>
                <span className="sr-only">{t('blocks.gives')}</span>
                <span>{outputs}</span>
            </TableCell>
            <TableCell label={t('blocks.tool')}>
                {block.usableAsTool ? (
                    <span className="flex flex-col items-start gap-1">
                        <Badge variant="info" icon={<Wrench />}>
                            {t('blocks.toolBadge')}
                        </Badge>
                        {usedBy.length > 0 && (
                            <span className="text-small text-text-2">
                                {usedBy.map((agent) => agent.name).join(', ')}
                            </span>
                        )}
                    </span>
                ) : (
                    <span className="text-muted-foreground">—</span>
                )}
            </TableCell>
            <TableCell label={t('blocks.usedIn')}>
                <span className={pipelines ? 'text-text-2' : 'text-muted-foreground'}>
                    {pipelines === undefined ? '—' : t('blocks.usedInCount', { count: pipelines })}
                </span>
            </TableCell>
        </TableRow>
    );
}
