import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { AgentNode } from '@landed/contracts';
import { Switch } from '@landed/design-system';
import { MemoryPicker } from '@landed/web-library';
import { projectQueries } from '@landed/web-projects';
import { useApiClient } from '@landed/web-shell';
import { Brain } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';

export interface AgentMemorySectionProps {
    readonly node: AgentNode;
    readonly workspaceId: string;
    /** The map's project; undefined on a flow's map. */
    readonly projectId?: string;
    readonly readOnly: boolean;
    readonly onChange: (update: (agent: AgentNode) => AgentNode) => void;
}

/**
 * An agent block's "Memory": the memories it always reads (given in full every time it runs),
 * as chips with Add, and "Can save memories" — drafts for approval in Inbox, or saved directly,
 * as the project's setting says, with a link to it.
 */
export function AgentMemorySection({
    node,
    workspaceId,
    projectId,
    readOnly,
    onChange,
}: AgentMemorySectionProps) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const api = useApiClient();
    const headingId = useId();
    const readsId = useId();
    const saveId = useId();
    const saveNoteId = useId();
    const project = useQuery({
        ...projectQueries.detail(api, workspaceId, projectId ?? ''),
        enabled: projectId !== undefined,
    });
    const projectName = project.data?.name;
    const direct = project.data?.agentMemories === 'saveDirectly';
    return (
        <section
            aria-labelledby={headingId}
            className="flex flex-col gap-2.5 rounded-box border border-indicator/60 px-3 py-3"
        >
            <h3 id={headingId} className="flex items-center gap-1.5 font-semibold">
                <Brain aria-hidden="true" className="size-3.5 text-link" />
                {t('memory.heading')}
            </h3>
            <span id={readsId} className="text-small text-text-2">
                {t('memory.alwaysReads')}
            </span>
            <div role="group" aria-labelledby={readsId}>
                <MemoryPicker
                    workspaceId={workspaceId}
                    value={node.memories}
                    onChange={(memories) => onChange((one) => ({ ...one, memories }))}
                    label={t('memory.alwaysReads')}
                    chipIcon="memory"
                    addLabel={t('memory.add')}
                    disabled={readOnly}
                    {...(projectId !== undefined
                        ? { scopes: [{ kind: 'project' as const, projectId }] }
                        : {})}
                />
            </div>
            <p className="text-small text-muted-foreground">
                {projectName
                    ? t('memory.alwaysReadsText', { project: projectName })
                    : t('memory.alwaysReadsTextNoProject')}
            </p>
            <div className="flex items-start justify-between gap-3 border-t border-line pt-2.5">
                <span className="flex flex-col gap-0.5">
                    <label htmlFor={saveId} className="font-medium">
                        {t('memory.canSave')}
                    </label>
                    <span id={saveNoteId} className="text-small text-muted-foreground">
                        {direct ? t('memory.savedDirectly') : t('memory.savedAsDrafts')}{' '}
                        {projectId !== undefined && (
                            <Link
                                to="/projects/$projectId/settings"
                                params={{ projectId }}
                                hash="agent-memories"
                                className="text-link underline underline-offset-3"
                            >
                                {t('memory.projectSetting')}
                            </Link>
                        )}
                    </span>
                </span>
                <Switch
                    id={saveId}
                    checked={node.canSaveMemories}
                    disabled={readOnly}
                    aria-describedby={saveNoteId}
                    onChange={(event) =>
                        onChange((one) => ({ ...one, canSaveMemories: event.target.checked }))
                    }
                />
            </div>
        </section>
    );
}
