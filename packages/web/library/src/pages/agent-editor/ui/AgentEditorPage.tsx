import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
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
import { skillQueries } from '../../../entities/skill';
import { useDeleteAgentAction } from '../../../features/delete-agent';
import { AgentEditor } from '../../../features/edit-agent';
import { useFileIo, useLandedFiles, useTransferFileActions } from '../../../features/transfer-item';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
import { ItemActionsMenu } from '../../../shared/ui/ItemActionsMenu';

const NOT_FOUND = 404;

export interface AgentEditorPageProps {
    readonly workspaceId: string;
    readonly agentId: string;
    /** "Used in": the pipeline steps that run it; the app passes the pipeline package's. */
    readonly usedIn?: ReactNode;
}

/**
 * `/agents/$agentId`: the agent's editor, under the breadcrumb "Agents / <name>", with Delete
 * and "Copy to…" (as an agent file, to a repository or a machine) for an Owner or an Admin. While it loads, a skeleton; an agent the workspace does not have
 * says so with a way back. Titled "<name> – Agents – Landed".
 */
export function AgentEditorPage({ workspaceId, agentId, usedIn }: AgentEditorPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const navigate = useNavigate();
    const canEdit = useCanEditLibrary();
    // Bumped by "Reload", so the editor starts again from the agent as stored now.
    const [loadCount, setLoadCount] = useState(0);
    const agent = useQuery({
        ...agentQueries.detail(api, workspaceId, agentId),
        staleTime: Infinity,
    });
    const skills = useQuery(skillQueries.list(api, workspaceId));
    const blocks = useQuery(blockQueries.list(api, workspaceId));
    const name = agent.data?.name;
    useDocumentTitle(name ? t('agent.title', { name }) : t('agents.title'));
    // What "Ask AI" attaches to a message asked from this page.
    useProvidePageContext(
        agent.data ? { kind: 'agent', id: agent.data.id, title: agent.data.name } : null,
    );
    usePageBreadcrumb(
        name
            ? [
                  { label: tCommon('workspaceNav.agents'), to: WorkspacePath.Agents },
                  { label: name, to: `${WorkspacePath.Agents}/${agentId}` },
              ]
            : undefined,
    );
    const back = () => void navigate({ to: WorkspacePath.Agents });
    const io = useFileIo(workspaceId, 'agent', useLandedFiles(workspaceId, 'agent'));
    const copy = io.copies?.find((one) => one.key === `landed:${agentId}`);
    const transfer = useTransferFileActions({
        workspaceId,
        io,
        copy: io.ready ? copy : undefined,
        canMove: false,
    });
    const removal = useDeleteAgentAction({
        workspaceId,
        agent: agent.data ?? { id: agentId, name: '' },
        onDeleted: back,
    });

    if (agent.data && skills.data && blocks.data) {
        return (
            <AgentEditor
                key={`${agent.data.id}:${loadCount}`}
                workspaceId={workspaceId}
                agent={agent.data}
                blocks={blocks.data.blocks}
                canEdit={canEdit}
                usedIn={usedIn}
                onCancel={back}
                onReload={() => {
                    void agent.refetch().then(() => setLoadCount((count) => count + 1));
                }}
                headerActions={
                    canEdit && (
                        <>
                            <ItemActionsMenu actions={[...transfer.actions, removal.action]} />
                            {transfer.dialog}
                            {removal.dialog}
                        </>
                    )
                }
            />
        );
    }
    if (agent.error instanceof ApiError && agent.error.status === NOT_FOUND) {
        return (
            <div className="flex flex-col items-start gap-3">
                <h1 className="text-h1">{tCommon('notFound.heading')}</h1>
                <p className="text-muted-foreground">{t('agent.notFound')}</p>
                <Button asChild variant="secondary">
                    <Link to={WorkspacePath.Agents}>{t('agent.backToAgents')}</Link>
                </Button>
            </div>
        );
    }
    if (agent.isError || skills.isError || blocks.isError) {
        return (
            <LoadFailed
                onRetry={() => {
                    void agent.refetch();
                    void skills.refetch();
                    void blocks.refetch();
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
