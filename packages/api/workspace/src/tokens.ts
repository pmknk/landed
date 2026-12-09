// Injection tokens for workspace's ports, so the API binds each port to one adapter
// (nestjs-conventions §5). Plain symbols: this package does not depend on Nest.
export const WORKSPACE_TRANSACTION = Symbol('workspace.WorkspaceTransaction');
