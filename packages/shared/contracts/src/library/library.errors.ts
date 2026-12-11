import { z } from 'zod';

/**
 * The codes the agent and skill endpoints answer with besides the shared ones:
 * `AgentNotFound` and `SkillNotFound` (404) for one the workspace does not have, or a caller
 * who is not its member; `SkillFolderTaken` (409) for a folder name another skill of the
 * workspace has; `UnknownSkill` (422) for an agent that lists a skill the workspace does not
 * have; `BlockNotFound` (404) like the others; `UnknownBlock` (422) for an agent that lists a
 * block the workspace does not have as a tool; `BlockKindChanged` (422) for a save of a block
 * as the other kind; `InvalidAgentRule` (422) for an agent's rule or check that does not fit its
 * block; `VersionNotFound` (404) for a version an item never had; `InvalidSubPipeline` (422),
 * with `problems`, for a sub-pipeline whose map breaks the rules; `UnknownSkillBlob` (422) for a
 * skill file whose bytes were never uploaded to the workspace. A Member who asks to change any of them is refused with
 * `NotAllowedForRole` (403).
 */
export const LibraryErrorCode = z.enum([
    'AgentNotFound',
    'SkillNotFound',
    'SkillFolderTaken',
    'UnknownSkill',
    'BlockNotFound',
    'UnknownBlock',
    'BlockKindChanged',
    'InvalidAgentRule',
    'VersionNotFound',
    'InvalidSubPipeline',
    'UnknownSkillBlob',
]);
export type LibraryErrorCode = z.infer<typeof LibraryErrorCode>;
