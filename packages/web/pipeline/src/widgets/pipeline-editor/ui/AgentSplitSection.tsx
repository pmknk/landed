import { pipelineWarnings, type AgentNode, type PipelineGraph } from '@landed/contracts';
import { Switch } from '@landed/design-system';
import { GitFork } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';

export interface AgentSplitSectionProps {
    readonly node: AgentNode;
    readonly graph: PipelineGraph;
    readonly readOnly: boolean;
    readonly onChange: (update: (agent: AgentNode) => AgentNode) => void;
}

/**
 * An agent block's "May split into sub-tickets" (off by default): its agent gets the Landed
 * tool `create_sub_tickets`, whose sub-tickets run in parallel on branches made from this
 * ticket's. When it is on and no Wait on sub-tickets follows the block, a note says nothing
 * waits for them or merges their work.
 */
export function AgentSplitSection({ node, graph, readOnly, onChange }: AgentSplitSectionProps) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const headingId = useId();
    const switchId = useId();
    const noteId = useId();
    const unwaited =
        node.maySplit &&
        pipelineWarnings(graph).some(
            ({ code, nodeId }) => code === 'splitWithoutWait' && nodeId === node.id,
        );
    return (
        <section
            aria-labelledby={headingId}
            className="flex flex-col gap-2.5 rounded-box border border-indicator/60 px-3 py-3"
        >
            <h3 id={headingId} className="flex items-center gap-1.5 font-semibold">
                <GitFork aria-hidden="true" className="size-3.5 text-link" />
                {t('split.heading')}
            </h3>
            <div className="flex items-start justify-between gap-3">
                <span className="flex flex-col gap-0.5">
                    <label htmlFor={switchId} className="font-medium">
                        {t('split.maySplit')}
                    </label>
                    <span id={noteId} className="text-small text-muted-foreground">
                        {t('split.text')}
                    </span>
                </span>
                <Switch
                    id={switchId}
                    checked={node.maySplit}
                    disabled={readOnly}
                    aria-describedby={noteId}
                    onChange={(event) =>
                        onChange((one) => ({ ...one, maySplit: event.target.checked }))
                    }
                />
            </div>
            {unwaited && (
                <p
                    role="note"
                    className="rounded-box bg-warn-bg px-2 py-1.5 text-small text-warn-text"
                >
                    {t('split.noWait')}
                </p>
            )}
        </section>
    );
}
