import { Logger } from '@nestjs/common';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

const logger = new Logger('Database');

/**
 * A Drizzle database on a pg pool for `databaseUrl` (`AppConfig.databaseUrl`, from
 * `LANDED_DATABASE_URL`). An idle connection that drops (e.g. Postgres restarts) is logged
 * and left to the pool, which opens a new one on the next query: it never stops the API.
 */
export function createDatabase(databaseUrl: string): NodePgDatabase {
    const pool = new Pool({ connectionString: databaseUrl });
    pool.on('error', (error) => {
        logger.warn(`An idle database connection failed: ${error.message}`);
    });
    return drizzle({ client: pool });
}
