import type { FileItemKind } from '../../../entities/skill';
import type { LandedFiles } from './file-io';
import { useLandedAgentFiles } from './landed-agents';
import { TransferFailed } from './skill-io';

/** Kinds Landed does not keep yet: nothing there, nothing saved. */
const NOT_KEPT: LandedFiles = {
    copies: [],
    unmappedOf: () => [],
    save: () => Promise.reject(new TransferFailed('invalid')),
    remove: () => Promise.reject(new TransferFailed('invalid')),
};

/** How a kind of file lives in Landed. */
export function useLandedFiles(workspaceId: string, kind: FileItemKind): LandedFiles {
    const agents = useLandedAgentFiles(workspaceId);
    return kind === 'agent' ? agents : NOT_KEPT;
}
