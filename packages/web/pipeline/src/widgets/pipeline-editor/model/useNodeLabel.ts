import { PipelineNodeKind, type PipelineGraph, type PipelineNode } from '@landed/contracts';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';

/**
 * How a block is named in selects, lists and problems: its title, or "New ticket", or "Done"
 * (numbered when the map has several), or a sub-pipeline's "Input" and "Output · <label>".
 */
export function useNodeLabel(
    graph: PipelineGraph,
    /** A sub-pipeline's outputs' labels, by key, for its Output nodes. */
    outputLabels?: ReadonlyMap<string, string>,
): (node: PipelineNode | undefined) => string {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    return useCallback(
        (node) => {
            if (node === undefined) return t('map.missingNode');
            if (node.kind === PipelineNodeKind.enum.start) return t('map.newTicket');
            if (node.kind === PipelineNodeKind.enum.done) {
                const dones = graph.nodes.filter(({ kind }) => kind === PipelineNodeKind.enum.done);
                const index = dones.findIndex(({ id }) => id === node.id);
                return dones.length > 1 ? t('map.doneNumbered', { n: index + 1 }) : t('map.done');
            }
            if (node.kind === PipelineNodeKind.enum.input) return t('map.input');
            if (node.kind === PipelineNodeKind.enum.output) {
                return t('map.outputNamed', {
                    name: outputLabels?.get(node.output) ?? node.output,
                });
            }
            return node.title;
        },
        [graph, outputLabels, t],
    );
}
