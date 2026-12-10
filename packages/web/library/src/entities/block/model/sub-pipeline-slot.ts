import type { Agent, SubPipelineBlock } from '@landed/contracts';
import type { ReactNode } from 'react';

/**
 * What the block editor page hands a sub-pipeline's editor, which the pipeline package draws:
 * the block, the workspace's agents, the page's header actions and its ways out.
 */
export interface SubPipelineEditorSlotProps {
    readonly workspaceId: string;
    readonly block: SubPipelineBlock;
    readonly agents: readonly Agent[];
    readonly canEdit: boolean;
    readonly usedInPipelines?: ReactNode;
    readonly headerActions: ReactNode;
    readonly onCancel: () => void;
    readonly onReload: () => void;
}
