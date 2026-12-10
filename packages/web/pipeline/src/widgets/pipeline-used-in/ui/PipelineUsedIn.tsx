import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { PipelineUseKind, type PipelineUse } from '@landed/contracts';
import { projectQueries } from '@landed/web-projects';
import { useApiClient } from '@landed/web-shell';
import { Workflow } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { pipelineQueries } from '../../../entities/pipeline';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';

export interface PipelineUsedInProps {
    readonly workspaceId: string;
    /** An agent, or a library block. */
    readonly item: 'agent' | 'block';
    readonly itemId: string;
}

/**
 * "Used in", for the library's editors: the projects whose pipelines use the agent or block,
 * each linked to its pipeline, with the pipeline blocks that use it (as a tool, when an agent
 * block may call it). The pipeline context says which blocks; the project names come from
 * the projects.
 */
export function PipelineUsedIn({ workspaceId, item, itemId }: PipelineUsedInProps) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const api = useApiClient();
    const uses = useQuery(pipelineQueries.uses(api, workspaceId));
    const projects = useQuery(projectQueries.list(api, workspaceId));
    if (!uses.data || !projects.data) {
        return uses.isError || projects.isError ? (
            <p className="text-small text-muted-foreground">{t('usedIn.failed')}</p>
        ) : (
            <span aria-hidden="true" className="m-skel h-10 w-full rounded-box" />
        );
    }
    const mine = uses.data.uses.filter(
        ({ kind, itemId: id }) =>
            id === itemId &&
            (item === 'agent'
                ? kind === PipelineUseKind.enum.agent
                : kind !== PipelineUseKind.enum.agent),
    );
    if (mine.length === 0) {
        return <p className="text-small text-muted-foreground">{t(`usedIn.empty.${item}`)}</p>;
    }
    const byProject = new Map<string, PipelineUse[]>();
    for (const use of mine)
        byProject.set(use.projectId, [...(byProject.get(use.projectId) ?? []), use]);
    return (
        <ul className="flex flex-col gap-3">
            {projects.data.projects
                .filter(({ id }) => byProject.has(id))
                .map((project) => (
                    <li key={project.id} className="flex flex-col gap-1">
                        <span className="flex items-center gap-2">
                            <Workflow
                                aria-hidden="true"
                                className="size-4 text-info-text"
                                strokeWidth={1.8}
                            />
                            <Link
                                to="/projects/$projectId/pipeline"
                                params={{ projectId: project.id }}
                                className="font-medium text-link underline underline-offset-3"
                            >
                                {t('usedIn.pipelineOf', { name: project.name })}
                            </Link>
                        </span>
                        <ul className="flex flex-col gap-0.5 ps-6">
                            {(byProject.get(project.id) ?? []).map((use) => (
                                <li
                                    key={`${use.nodeId}:${use.kind}`}
                                    className="text-small text-text-2"
                                >
                                    {use.nodeTitle}
                                    {use.kind === PipelineUseKind.enum.tool && (
                                        <span className="text-muted-foreground">
                                            {' '}
                                            · {t('usedIn.asTool')}
                                        </span>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </li>
                ))}
        </ul>
    );
}
