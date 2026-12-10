// Injection tokens for project's ports, so the API binds each port to one adapter
// (nestjs-conventions §5). Plain symbols: this package does not depend on Nest.
export const PROJECT_REPOSITORY = Symbol('project.ProjectRepository');
export const PROJECT_WORKSPACES = Symbol('project.Workspaces');
export const PROJECT_WORKERS = Symbol('project.Workers');
export const PROJECT_REPOSITORY_USES = Symbol('project.RepositoryUses');
export const PROJECT_REPOSITORY_STORE = Symbol('project.RepositoryStore');
