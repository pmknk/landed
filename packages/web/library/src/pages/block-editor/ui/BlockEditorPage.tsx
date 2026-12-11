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
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import { blockQueries } from '../../../entities/block';
import { DeleteBlockButton } from '../../../features/delete-block';
import { BlockEditor } from '../../../features/edit-block';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';

const NOT_FOUND = 404;

export interface BlockEditorPageProps {
    readonly workspaceId: string;
    readonly blockId: string;
    /** The pipelines that use it; the app passes the pipeline package's "Used in". */
    readonly usedInPipelines?: ReactNode;
}

/**
 * `/blocks/$blockId`: the block's editor, under the breadcrumb "Blocks / <name>", with Delete
 * for an Owner or an Admin. While it loads, a skeleton; a block the workspace does not have
 * says so with a way back; a flow opens in Flows. Titled "<name> – Blocks – Landed".
 */
export function BlockEditorPage({ workspaceId, blockId, usedInPipelines }: BlockEditorPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const navigate = useNavigate();
    const canEdit = useCanEditLibrary();
    // Bumped by "Reload", so the editor starts again from the block as stored now.
    const [loadCount, setLoadCount] = useState(0);
    const block = useQuery({
        ...blockQueries.detail(api, workspaceId, blockId),
        staleTime: Infinity,
    });
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const name = block.data?.name;
    useDocumentTitle(name ? t('block.title', { name }) : t('blocks.title'));
    // What "Ask AI" attaches to a message asked from this page.
    useProvidePageContext(
        block.data ? { kind: 'block', id: block.data.id, title: block.data.name } : null,
    );
    usePageBreadcrumb(
        name
            ? [
                  { label: tCommon('workspaceNav.blocks'), to: WorkspacePath.Blocks },
                  { label: name, to: `${WorkspacePath.Blocks}/${blockId}` },
              ]
            : undefined,
    );
    const back = () => void navigate({ to: WorkspacePath.Blocks });

    const reload = () => {
        void block.refetch().then(() => setLoadCount((count) => count + 1));
    };
    if (block.data?.kind === 'subpipeline') {
        return <Navigate to="/flows/$flowId" params={{ flowId: block.data.id }} replace />;
    }
    if (block.data && agents.data) {
        const headerActions = canEdit && (
            <DeleteBlockButton workspaceId={workspaceId} block={block.data} onDeleted={back} />
        );
        return (
            <BlockEditor
                key={`${block.data.id}:${loadCount}`}
                workspaceId={workspaceId}
                block={block.data}
                usedInPipelines={usedInPipelines}
                agents={agents.data.agents}
                canEdit={canEdit}
                onCancel={back}
                onReload={reload}
                headerActions={headerActions}
            />
        );
    }
    if (block.error instanceof ApiError && block.error.status === NOT_FOUND) {
        return (
            <div className="flex flex-col items-start gap-3">
                <h1 className="text-h1">{tCommon('notFound.heading')}</h1>
                <p className="text-muted-foreground">{t('block.notFound')}</p>
                <Button asChild variant="secondary">
                    <Link to={WorkspacePath.Blocks}>{t('block.backToBlocks')}</Link>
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
            <span aria-hidden="true" className="m-skel h-40 w-full rounded-box" />
            <span aria-hidden="true" className="m-skel h-64 w-full rounded-box" />
        </div>
    );
}
