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
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import { landedCatalogSkill, skillQueries } from '../../../entities/skill';
import { useDeleteSkillAction } from '../../../features/delete-skill';
import { SkillEditor } from '../../../features/edit-skill';
import { useTransferActions } from '../../../features/transfer-item';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
import { ItemActionsMenu } from '../../../shared/ui/ItemActionsMenu';

const NOT_FOUND = 404;

export interface SkillEditorPageProps {
    readonly workspaceId: string;
    readonly skillId: string;
}

/**
 * `/skills/$skillId`: the skill's editor, under the breadcrumb "Skills / <name>", with Delete,
 * "Copy to…" and "Move to…" for an Owner or an Admin. While it loads, a skeleton; a skill the workspace does not have
 * says so with a way back. Titled "<name> – Skills – Landed".
 */
export function SkillEditorPage({ workspaceId, skillId }: SkillEditorPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const navigate = useNavigate();
    const canEdit = useCanEditLibrary();
    // Bumped by "Reload", so the editor starts again from the skill as stored now.
    const [loadCount, setLoadCount] = useState(0);
    const skill = useQuery({
        ...skillQueries.detail(api, workspaceId, skillId),
        staleTime: Infinity,
    });
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const name = skill.data?.name;
    useDocumentTitle(name ? t('skill.title', { name }) : t('skills.title'));
    // What "Ask AI" attaches to a message asked from this page.
    useProvidePageContext(
        skill.data ? { kind: 'skill', id: skill.data.id, title: skill.data.name } : null,
    );
    usePageBreadcrumb(
        name
            ? [
                  { label: tCommon('workspaceNav.skills'), to: WorkspacePath.Skills },
                  { label: name, to: `${WorkspacePath.Skills}/${skillId}` },
              ]
            : undefined,
    );
    const back = () => void navigate({ to: WorkspacePath.Skills });
    const transfer = useTransferActions({
        workspaceId,
        skill: skill.data ? landedCatalogSkill(skill.data) : undefined,
    });
    const removal = useDeleteSkillAction({
        workspaceId,
        skill: skill.data ?? { id: skillId, name: '' },
        onDeleted: back,
    });

    if (skill.data && agents.data) {
        return (
            <SkillEditor
                key={`${skill.data.id}:${loadCount}`}
                workspaceId={workspaceId}
                skill={skill.data}
                agents={agents.data.agents}
                canEdit={canEdit}
                onCancel={back}
                onReload={() => {
                    void skill.refetch().then(() => setLoadCount((count) => count + 1));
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
    if (skill.error instanceof ApiError && skill.error.status === NOT_FOUND) {
        return (
            <div className="flex flex-col items-start gap-3">
                <h1 className="text-h1">{tCommon('notFound.heading')}</h1>
                <p className="text-muted-foreground">{t('skill.notFound')}</p>
                <Button asChild variant="secondary">
                    <Link to={WorkspacePath.Skills}>{t('skill.backToSkills')}</Link>
                </Button>
            </div>
        );
    }
    if (skill.isError || agents.isError) {
        return (
            <LoadFailed
                onRetry={() => {
                    void skill.refetch();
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
