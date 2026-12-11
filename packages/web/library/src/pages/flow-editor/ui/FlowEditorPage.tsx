import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import { Button } from '@landed/design-system';
import {
    ApiError,
    COMMON_NAMESPACE,
    LoadFailed,
    WorkspacePath,
    useApiClient,
    useDocumentTitle,
    useProvidePageContext,
    usePageBreadcrumb,
} from '@landed/web-shell';
import { Fragment, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import { blockQueries, type SubPipelineEditorSlotProps } from '../../../entities/block';
import { DeleteBlockButton } from '../../../features/delete-block';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';

const NOT_FOUND = 404;

export interface FlowEditorPageProps {
    readonly workspaceId: string;
    readonly flowId: string;
    /** The projects' maps that use it; the app passes the pipeline package's "Used in". */
    readonly usedInPipelines?: ReactNode;
    /** The flow's map editor. The app passes the pipeline package's. */
    readonly flowEditor: (props: SubPipelineEditorSlotProps) => ReactNode;
}

/**
 * `/flows/$flowId`: a flow's map editor, under the breadcrumb "Flows / <name>", with Delete for
 * an Owner or an Admin. While it loads, a skeleton; a flow the workspace does not have says so
 * with a way back; a block that is not a flow opens in Blocks. Titled "<name> – Flows – Landed".
 */
export function FlowEditorPage({
    workspaceId,
    flowId,
    usedInPipelines,
    flowEditor,
}: FlowEditorPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const navigate = useNavigate();
    const canEdit = useCanEditLibrary();
    // Bumped by "Reload", so the editor starts again from the flow as stored now.
    const [loadCount, setLoadCount] = useState(0);
    const block = useQuery({
        ...blockQueries.detail(api, workspaceId, flowId),
        staleTime: Infinity,
    });
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const name = block.data?.name;
    useDocumentTitle(name ? t('flow.title', { name }) : t('flows.title'));
    // What "Ask AI" attaches to a message asked from this page.
    useProvidePageContext(
        block.data ? { kind: 'flow', id: block.data.id, title: block.data.name } : null,
    );
    usePageBreadcrumb(
        name
            ? [
                  { label: tCommon('workspaceNav.flows'), to: WorkspacePath.Flows },
                  { label: name, to: `${WorkspacePath.Flows}/${flowId}` },
              ]
            : undefined,
    );
    const back = () => void navigate({ to: WorkspacePath.Flows });
    const reload = () => {
        void block.refetch().then(() => setLoadCount((count) => count + 1));
    };

    if (block.data && block.data.kind !== 'subpipeline') {
        return <Navigate to="/blocks/$blockId" params={{ blockId: block.data.id }} replace />;
    }
    if (block.data && agents.data) {
        return (
            <Fragment key={`${block.data.id}:${loadCount}`}>
                {flowEditor({
                    workspaceId,
                    block: block.data,
                    agents: agents.data.agents,
                    canEdit,
                    usedInPipelines,
                    headerActions: canEdit && (
                        <DeleteBlockButton
                            workspaceId={workspaceId}
                            block={block.data}
                            onDeleted={back}
                        />
                    ),
                    onCancel: back,
                    onReload: reload,
                })}
            </Fragment>
        );
    }
    if (block.error instanceof ApiError && block.error.status === NOT_FOUND) {
        return (
            <div className="flex flex-col items-start gap-3">
                <h1 className="text-h1">{tCommon('notFound.heading')}</h1>
                <p className="text-muted-foreground">{t('flow.notFound')}</p>
                <Button asChild variant="secondary">
                    <Link to={WorkspacePath.Flows}>{t('flow.backToFlows')}</Link>
                </Button>
            </div>
        );
    }
    if (block.isError || agents.isError) {
        return (
            <LoadFailed
                onRetry={() => {
                    void block.refetch();
                    void agents.refetch();
                }}
            />
        );
    }
    return (
        <div aria-busy="true" className="flex flex-col gap-4">
            <p className="sr-only">{tCommon('pending')}</p>
            <span aria-hidden="true" className="m-skel h-14 w-80 rounded-box" />
            <span aria-hidden="true" className="m-skel h-[36rem] w-full rounded-panel" />
        </div>
    );
}
