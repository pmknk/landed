// Injection tokens for run's ports, so the API binds each port to one adapter
// (nestjs-conventions §5). Plain symbols: this package does not depend on Nest.
export const RUN_TRANSACTION = Symbol('run.RunTransaction');
export const TICKET_REPOSITORY = Symbol('run.TicketRepository');
export const JOB_REPOSITORY = Symbol('run.JobRepository');
export const INBOX_REPOSITORY = Symbol('run.InboxRepository');
export const RUN_PROJECTS = Symbol('run.Projects');
export const RUN_PIPELINES = Symbol('run.Pipelines');
export const RUN_LIBRARY = Symbol('run.Library');
export const RUN_PEOPLE = Symbol('run.People');
export const TEST_RUN_REPOSITORY = Symbol('run.TestRunRepository');
export const RUN_WORKERS = Symbol('run.Workers');
export const RUN_WAIT_HOOKS = Symbol('run.WaitHooks');
export const RUN_REPOSITORIES = Symbol('run.Repositories');
export const CHAT_REPOSITORY = Symbol('run.ChatRepository');
export const RUN_SKILL_INDEX = Symbol('run.SkillIndexSink');
export const RUN_MCP_SERVER_TESTS = Symbol('run.McpServerTests');
export const USAGE_READS = Symbol('run.UsageReads');
export const RUN_MEMORIES = Symbol('run.Memories');
export const RUN_LOG_REPOSITORY = Symbol('run.RunLogRepository');
