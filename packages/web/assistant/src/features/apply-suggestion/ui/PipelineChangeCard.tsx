import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
    applyPipelineChange,
    emptyPipelineGraph,
    nodeTitle,
    resolveAgentRefs,
    ChangeMark,
    type ChatSuggestion,
    type PipelineChangeCatalog,
    type Role,
} from '@landed/contracts';
import { Button, Spinner } from '@landed/design-system';
import { agentQueries, blockQueries } from '@landed/web-library';
import { PipelineChangeList, PipelineMiniMap, pipelineQueries } from '@landed/web-pipeline';
import { repositoryQueries } from '@landed/web-projects';
import {
    AiChangeStatus,
    handAiPipelineChange,
    setAiChangeState,
    useAiChangeState,
    useAnnounce,
    useApiClient,
} from '@landed/web-shell';
import { AlertTriangle, ExternalLink, Undo2, Workflow } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { useApplyWithResult } from '../api/apply-suggestion';
import { agentPicksOf, type ChainStep } from '../model/chain';
import { canEditLibrary } from '../model/roles';
import { useProposalActions } from '../model/proposal-actions';
import { SuggestionShell } from './SuggestionShell';

const EDITOR_ROUTE = '/projects/$projectId/pipelines/$pipelineId';

export interface PipelineChangeCardProps {
    readonly workspaceId: string;
    readonly conversationId: string;
    readonly suggestion: Extract<ChatSuggestion, { kind: 'pipelineChange' }>;
    readonly role: Role | undefined;
    readonly step: ChainStep | undefined;
}

/**
 * A pipeline change Claude suggested: a mini map of the pipeline with the change applied (new
 * blocks and wires green, changed ones amber), the list of changes, and "Open in editor", which
 * hands the change to the pipeline's editor unsaved: the person reviews it there and saves it,
 * or undoes it. The change applies to the pipeline as it is now, so the card says so when the
 * map changed since Claude read it and which changes no longer fit.
 */
export function PipelineChangeCard({
    workspaceId,
    conversationId,
    suggestion,
    role,
    step,
}: PipelineChangeCardProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const navigate = useNavigate();
    const titleId = useId();
    const { projectId, pipelineId } = suggestion;
    const pipeline = useQuery({
        ...pipelineQueries.one(api, workspaceId, projectId ?? '', pipelineId ?? ''),
        enabled: projectId !== null && pipelineId !== null,
    });
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const blocks = useQuery(blockQueries.list(api, workspaceId));
    const repositories = useQuery(repositoryQueries.list(api, workspaceId));
    const local = useAiChangeState(suggestion.id);
    const actions = useProposalActions();
    const [failed, setFailed] = useState(false);

    const picks = useMemo(
        () =>
            agentPicksOf(
                step,
                (id) => repositories.data?.repositories.find((one) => one.id === id)?.key,
            ),
        [step, repositories.data],
    );
    const ops = useMemo(() => resolveAgentRefs(suggestion.ops, picks), [suggestion.ops, picks]);
    const preview = useMemo(() => {
        if (!pipeline.data || !agents.data || !blocks.data || !repositories.data) return null;
        const all = agents.data.agents;
        const catalog: PipelineChangeCatalog = {
            agentIds: new Set(all.map(({ id }) => id)),
            agents: new Map(all.map((agent) => [agent.id, agent])),
            blocks: new Map(blocks.data.blocks.map((block) => [block.id, block])),
            repositoryKeys: new Set(repositories.data.repositories.map(({ key }) => key)),
            agentNames: new Map(all.map(({ id, name }) => [id, name])),
            refs: new Map(
                (step?.uses ?? []).map((made) => {
                    const pick = picks.get(made.ref);
                    return [
                        made.ref,
                        {
                            name: made.name,
                            id: pick !== undefined && 'landedId' in pick ? pick.landedId : null,
                            repoAgent: pick !== undefined && 'repo' in pick ? pick.repo : null,
                            machineAgent:
                                pick !== undefined && 'machine' in pick ? pick.machine : null,
                        },
                    ];
                }),
            ),
        };
        return applyPipelineChange(pipeline.data.graph ?? emptyPipelineGraph(), ops, catalog);
    }, [pipeline.data, agents.data, blocks.data, repositories.data, ops, step, picks]);

    const open = useApplyWithResult({
        workspaceId,
        conversationId,
        suggestionId: suggestion.id,
        itemKeys: [],
        run: () =>
            Promise.resolve({
                place: null,
                itemId: null,
                name: null,
                repositoryId: null,
                workerId: null,
                path: null,
                prUrl: null,
                openedInEditor: true,
            }),
    });

    const handOver = () => {
        if (projectId === null || pipelineId === null) return;
        handAiPipelineChange({
            suggestionId: suggestion.id,
            projectId,
            pipelineId,
            summary: suggestion.summary,
            ops,
            baseVersion: suggestion.baseVersion,
        });
        void navigate({ to: EDITOR_ROUTE, params: { projectId, pipelineId } });
    };
    const onOpen = async () => {
        setFailed(false);
        try {
            if (!suggestion.applied) await open.mutateAsync();
            handOver();
            announce(t('suggestion.pipeline.openedAnnounce'));
        } catch {
            setFailed(true);
        }
    };

    // Undone in the editor (or from here): the card offers the change again.
    const undone = local?.status === AiChangeStatus.Undone;
    const done = (suggestion.applied || open.isSuccess) && !undone;
    const pending = preview ? Object.keys(preview.pending).length > 0 : false;
    const canEdit = canEditLibrary(role);
    const blocked = (step?.needs.length ?? 0) > 0;
    const moved =
        pipeline.data !== undefined &&
        suggestion.baseVersion !== null &&
        pipeline.data.version !== suggestion.baseVersion;
    const loading = pipeline.isPending || agents.isPending || blocks.isPending;
    const missing = projectId === null || pipelineId === null || pipeline.isError;
    const to =
        projectId !== null && pipelineId !== null
            ? `/projects/${projectId}/pipelines/${pipelineId}`
            : undefined;

    return (
        <SuggestionShell
            workspaceId={workspaceId}
            conversationId={conversationId}
            suggestion={suggestion}
            titleId={titleId}
            icon={<Workflow aria-hidden="true" />}
            to={to}
            step={step}
            done={done}
            footer={
                canEdit ? (
                    <>
                        {failed && (
                            <span role="alert" className="text-err-text">
                                {t('suggestion.failure.failed')}
                            </span>
                        )}
                        {actions !== null && (
                            <Button
                                size="sm"
                                variant="secondary"
                                onClick={() =>
                                    void actions.apply([suggestion.id]).catch(() => undefined)
                                }
                                disabled={actions.busy || blocked || preview === null}
                                aria-describedby={titleId}
                            >
                                {t('proposal.applyNow')}
                            </Button>
                        )}
                        <Button
                            size="sm"
                            onClick={() => void onOpen()}
                            disabled={open.isPending || blocked || preview === null}
                            aria-describedby={titleId}
                        >
                            {open.isPending ? (
                                <Spinner className="size-3.5" />
                            ) : (
                                <ExternalLink aria-hidden="true" />
                            )}
                            {t('suggestion.pipeline.open')}
                        </Button>
                    </>
                ) : (
                    <span className="text-muted-foreground">
                        {t('suggestion.readOnly.pipelineRole')}
                    </span>
                )
            }
        >
            {loading && !missing ? (
                <p className="flex items-center gap-2 text-muted-foreground">
                    <Spinner className="size-3.5" />
                    {t('suggestion.loading')}
                </p>
            ) : missing || preview === null ? (
                <p className="text-err-text">{t('suggestion.missing')}</p>
            ) : (
                <>
                    {!done && (
                        <>
                            <div className="rounded-sm border border-line bg-background p-2">
                                <PipelineMiniMap
                                    graph={preview.graph}
                                    marks={preview.marks}
                                    newLabel={t('suggestion.pipeline.newTag')}
                                    label={t('suggestion.pipeline.mapLabel', {
                                        name: suggestion.pipelineName ?? '',
                                        blocks: preview.graph.nodes
                                            .flatMap((node) => nodeTitle(node) ?? [])
                                            .join(', '),
                                    })}
                                    className="max-h-56"
                                />
                                <Legend />
                            </div>
                            <PipelineChangeList
                                notes={preview.notes}
                                pendingName={(nodeId) => {
                                    const ref = preview.pending[nodeId];
                                    return ref === undefined
                                        ? null
                                        : (step?.uses.find((made) => made.ref === ref)?.name ??
                                              ref);
                                }}
                            />
                        </>
                    )}
                    {moved && !done && (
                        <p className="flex items-start gap-1.5 text-text-2">
                            <AlertTriangle
                                aria-hidden="true"
                                className="mt-0.5 size-3.5 shrink-0 text-warn-text"
                            />
                            {t('suggestion.pipeline.moved', {
                                from: suggestion.baseVersion,
                                to: pipeline.data.version,
                            })}
                        </p>
                    )}
                    {preview.errors.length > 0 && !done && (
                        <div
                            role="note"
                            className="rounded-sm bg-warn-bg px-2 py-1.5 text-warn-text"
                        >
                            <p className="font-semibold">
                                {t('suggestion.pipeline.notFit', { count: preview.errors.length })}
                            </p>
                            <ul className="list-disc ps-4">
                                {preview.errors.map((error) => (
                                    <li key={error.index}>{error.message}</li>
                                ))}
                            </ul>
                        </div>
                    )}
                    {pending && !done && step?.needs.length === 0 && (
                        <p className="text-muted-foreground">{t('suggestion.pipeline.pending')}</p>
                    )}
                    {done && (
                        <DoneLine
                            status={
                                local?.status ??
                                // Applied by the API (Apply now, Apply all): saved, not opened.
                                (suggestion.result !== null && !suggestion.result.openedInEditor
                                    ? AiChangeStatus.Saved
                                    : null)
                            }
                            version={local?.version ?? null}
                            to={to}
                            onShow={handOver}
                            onUndo={() => {
                                setAiChangeState(suggestion.id, AiChangeStatus.Undone);
                                announce(t('suggestion.pipeline.undoneAnnounce'));
                            }}
                        />
                    )}
                </>
            )}
        </SuggestionShell>
    );
}

/** What the colours on the mini map mean. */
function Legend() {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    return (
        <p className="mt-1.5 flex items-center gap-3 text-[0.6875rem] text-muted-foreground">
            <span className="flex items-center gap-1">
                <span
                    aria-hidden="true"
                    className="size-2.5 rounded-[3px] border border-dashed border-ok-text bg-ok-bg"
                />
                {t(`suggestion.pipeline.legend.${ChangeMark.New}`)}
            </span>
            <span className="flex items-center gap-1">
                <span
                    aria-hidden="true"
                    className="size-2.5 rounded-[3px] border border-dashed border-warn-text bg-warn-bg"
                />
                {t(`suggestion.pipeline.legend.${ChangeMark.Changed}`)}
            </span>
        </p>
    );
}

/** The done state: opened in the editor (not saved yet), or saved there. */
function DoneLine({
    status,
    version,
    to,
    onShow,
    onUndo,
}: {
    readonly status: AiChangeStatus | null;
    readonly version: number | null;
    readonly to: string | undefined;
    readonly onShow: () => void;
    readonly onUndo: () => void;
}) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    if (status === AiChangeStatus.Saved) {
        return (
            <p className="text-ok-text">
                {version === null
                    ? t('suggestion.pipeline.savedApplied')
                    : t('suggestion.pipeline.saved', { version })}
                {to !== undefined && (
                    <>
                        {' · '}
                        <Link to={to} className="underline underline-offset-3">
                            {t('suggestion.pipeline.view')}
                        </Link>
                    </>
                )}
            </p>
        );
    }
    return (
        <div className="flex flex-wrap items-center gap-2">
            <p className="me-auto text-text-2">{t('suggestion.pipeline.opened')}</p>
            <Button size="sm" variant="ghost" onClick={onShow}>
                {t(
                    status === AiChangeStatus.Opened
                        ? 'suggestion.pipeline.show'
                        : 'suggestion.pipeline.openAgain',
                )}
            </Button>
            {status === AiChangeStatus.Opened && (
                <Button size="sm" variant="secondary" onClick={onUndo}>
                    <Undo2 aria-hidden="true" />
                    {t('suggestion.pipeline.undo')}
                </Button>
            )}
        </div>
    );
}
