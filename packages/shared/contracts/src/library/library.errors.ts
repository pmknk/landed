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
 * skill file whose bytes were never uploaded to the workspace; `InstructionNotFound` (404),
 * `InstructionNameTaken` (409) and `UnknownInstruction` (422) as their skill counterparts;
 * `MemoryNotFound` (404) and `MemoryNameTaken` (409, another memory of its scope has the name). A Member who asks to change any of them is refused with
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
    'InstructionNotFound',
    'InstructionNameTaken',
    'UnknownInstruction',
    'MemoryNotFound',
    'MemoryNameTaken',
    /** An MCP server the workspace does not have (404). */
    'McpServerNotFound',
    /** Another MCP server of the workspace has the name (409). */
    'McpServerNameTaken',
    /** An agent attaches an MCP server the workspace does not have (422). */
    'UnknownMcpServer',
    /** An agent attaches a server from workers that is not enabled for agents (409). */
    'WorkerMcpServerNotEnabled',
    /** Forget a server from workers that a worker still reports (409). */
    'WorkerMcpServerStillReported',
    /** Forget a server from workers that an agent still attaches (409). */
    'WorkerMcpServerInUse',
]);
export type LibraryErrorCode = z.infer<typeof LibraryErrorCode>;
