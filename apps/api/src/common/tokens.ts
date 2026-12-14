// Injection tokens for the app-wide ports every context module may inject.

/** The Drizzle database (`NodePgDatabase`) on the app's Postgres pool. */
export const DATABASE = Symbol('DATABASE');
/** The `Clock` the whole app reads the time from. */
export const CLOCK = Symbol('CLOCK');
/** The `IdGenerator` new aggregates get their ids from. */
export const IDS = Symbol('IDS');
/** The `EventBus` use cases publish their events to. */
export const EVENT_BUS = Symbol('EVENT_BUS');
/** The deployment's `AppConfig`, parsed from the environment once at start-up. */
export const APP_CONFIG = Symbol('APP_CONFIG');
/** The `WakeBell` workers' long polls wait on (`jobs:<workspaceId>`, `mcp`). */
export const WAKE_BELL = Symbol('WAKE_BELL');
