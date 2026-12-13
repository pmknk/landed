// Injection tokens for library's ports, so the API binds each port to one adapter
// (nestjs-conventions §5). Plain symbols: this package does not depend on Nest.
export const AGENT_REPOSITORY = Symbol('library.AgentRepository');
export const SKILL_REPOSITORY = Symbol('library.SkillRepository');
export const BLOCK_REPOSITORY = Symbol('library.BlockRepository');
export const LIBRARY_WORKSPACES = Symbol('library.Workspaces');
export const VERSION_HISTORY = Symbol('library.VersionHistory');
export const LIBRARY_PEOPLE = Symbol('library.People');
export const SKILL_BLOB_STORE = Symbol('library.SkillBlobStore');
export const SKILL_INDEX = Symbol('library.SkillIndexRepository');
export const REPO_CHANGES = Symbol('library.RepoChangeStore');
export const INDEXED_ITEMS = Symbol('library.IndexedItemStore');
export const INSTRUCTION_REPOSITORY = Symbol('library.InstructionRepository');
export const MEMORY_REPOSITORY = Symbol('library.MemoryRepository');
export const MEMORY_USES = Symbol('library.MemoryUseStore');
export const MCP_SERVER_REPOSITORY = Symbol('library.McpServerRepository');
export const WORKER_MCP_STORE = Symbol('library.WorkerMcpStore');
