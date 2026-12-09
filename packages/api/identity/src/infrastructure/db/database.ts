import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgDatabase } from 'drizzle-orm/pg-core';

/**
 * What identity's Drizzle adapters write through: the database itself (`NodePgDatabase`) or
 * a transaction on it, so the same adapter works inside and outside `DrizzleIdentityTransaction`.
 */
export type IdentityDatabase = PgDatabase<NodePgQueryResultHKT>;
