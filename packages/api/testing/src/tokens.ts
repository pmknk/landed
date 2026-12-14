// Injection tokens for testing's ports, so the API binds each port to one adapter
// (nestjs-conventions §5). Plain symbols: this package does not depend on Nest.
export const TEST_STORE = Symbol('testing.TestStore');
export const TESTING_WORKSPACES = Symbol('testing.Workspaces');
export const TESTING_PEOPLE = Symbol('testing.People');
export const TEST_TICKETS = Symbol('testing.Tickets');
export const TEST_WORKERS = Symbol('testing.Workers');
export const TEST_JOBS = Symbol('testing.Jobs');
export const TEST_ENVIRONMENTS = Symbol('testing.Environments');
