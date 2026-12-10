import { z } from 'zod';

/**
 * The codes the agent and skill endpoints answer with besides the shared ones:
 * `AgentNotFound` and `SkillNotFound` (404) for one the workspace does not have, or a caller
 * who is not its member; `SkillFolderTaken` (409) for a folder name another skill of the
 * workspace has; `UnknownSkill` (422) for an agent that lists a skill the workspace does not
 * have. A Member who asks to change either is refused with `NotAllowedForRole` (403).
 */
export const LibraryErrorCode = z.enum([
    'AgentNotFound',
    'SkillNotFound',
    'SkillFolderTaken',
    'UnknownSkill',
]);
export type LibraryErrorCode = z.infer<typeof LibraryErrorCode>;
