import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgDatabase } from 'drizzle-orm/pg-core';

/**
 * What pipeline's Drizzle adapters write through: the database itself (`NodePgDatabase`) or a
 * transaction on it.
 */
export type PipelineDatabase = PgDatabase<NodePgQueryResultHKT>;
