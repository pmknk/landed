// Injection tokens for worker's ports, so the API binds each port to one adapter
// (nestjs-conventions §5). Plain symbols: this package does not depend on Nest.
export const WORKER_REPOSITORY = Symbol('worker.WorkerRepository');
export const WORKER_TOKENS = Symbol('worker.WorkerTokens');
export const WORKSPACES = Symbol('worker.Workspaces');
export const TERMINAL_SESSIONS = Symbol('worker.TerminalSessions');
export const TERMINAL_RELAY = Symbol('worker.TerminalRelay');
export const REPOSITORY_FOLDERS = Symbol('worker.RepositoryFolders');
export const PAGE_STORE = Symbol('worker.PageStore');
export const PAGE_REPOSITORIES = Symbol('worker.PageRepositories');
export const PAGE_FRAME_TOKENS = Symbol('worker.PageFrameTokens');
