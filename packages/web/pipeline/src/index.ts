// @landed/web-pipeline: what the app's routes may import from the pipeline package — a
// project's pipeline editor, the library's "Used in" and its counts, the pipeline entity, and
// the package's messages.
export {
    PipelineEditor,
    SubPipelineEditor,
    TicketMap,
    type NewAgentSlot,
    type NewAgentSlotProps,
    type PipelineEditorProps,
    type SubPipelineEditorProps,
    type TicketMapProps,
} from './widgets/pipeline-editor';
export {
    PipelineUsedIn,
    usePipelineUseCounts,
    useProjectsUsing,
    type PipelineUseCounts,
    type PipelineUsedInProps,
    type ProjectUsing,
} from './widgets/pipeline-used-in';
export {
    PIPELINE_COLOR_TONE,
    PipelineChangeList,
    PipelineIcon,
    PipelineMiniMap,
    mapLabelOf,
    pipelineQueries,
    type PipelineChangeListProps,
    type PipelineIconProps,
    type PipelineMiniMapProps,
} from './entities/pipeline';
export { PipelinesPage, type PipelinesPageProps } from './pages/pipelines';
export { PIPELINE_NAMESPACE, pipelineMessages } from './shared/i18n/pipeline-messages';
