import type { FileItemKind } from '../../../entities/skill';
import type { LandedFiles } from './file-io';
import { useLandedAgentFiles } from './landed-agents';
import { useLandedInstructionFiles } from './landed-instructions';

/** How a kind of file lives in Landed. */
export function useLandedFiles(workspaceId: string, kind: FileItemKind): LandedFiles {
    const agents = useLandedAgentFiles(workspaceId);
    const instructions = useLandedInstructionFiles(workspaceId);
    return kind === 'agent' ? agents : instructions;
}
