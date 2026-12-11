// Injection tokens for pipeline's ports, so the API binds each port to one adapter
// (nestjs-conventions §5). Plain symbols: this package does not depend on Nest.
export const PIPELINE_REPOSITORY = Symbol('pipeline.PipelineRepository');
export const PIPELINE_WORKSPACES = Symbol('pipeline.Workspaces');
export const PIPELINE_PROJECTS = Symbol('pipeline.Projects');
export const PIPELINE_LIBRARY = Symbol('pipeline.Library');
export const PIPELINE_WAIT_HOOKS = Symbol('pipeline.WaitHookRepository');
export const PIPELINE_WAIT_HOOK_SECRETS = Symbol('pipeline.WaitHookSecrets');
export const PIPELINE_PICK_RULES = Symbol('pipeline.PickRuleRepository');
export const PIPELINE_TICKETS = Symbol('pipeline.PipelineTickets');
