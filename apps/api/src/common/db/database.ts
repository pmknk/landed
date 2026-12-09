import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

/**
 * A Drizzle database on a pg pool for `databaseUrl` (`AppConfig.databaseUrl`, from
 * `LANDED_DATABASE_URL`).
 */
export function createDatabase(databaseUrl: string): NodePgDatabase {
    return drizzle({ client: new Pool({ connectionString: databaseUrl }) });
}
