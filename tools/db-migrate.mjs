// `npm run db:migrate`: applies every context's pending Drizzle migrations to the database
// at LANDED_DATABASE_URL (from the environment, or `.env` through the npm script). Each
// context records its migrations in its own table, so neither skips the other's. Running it
// again applies nothing. The API never migrates on start; a deployment runs this first. Runs
// against one database take turns (a Postgres advisory lock), so replicas that start at
// once apply each migration once.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

/**
 * The contexts with migrations, in the order they are applied. A context joins this list
 * when it is scaffolded; until its first migration exists it is skipped, since drizzle's
 * migrator refuses a folder without a journal.
 */
const CONTEXTS = [
    'identity',
    'workspace',
    'worker',
    'library',
    'project',
    'pipeline',
    'run',
    'testing',
];

/** The advisory lock key every run of this command takes on the database. */
const MIGRATION_LOCK = 'landed:db:migrate';

/** A context's drizzle-kit migrations folder, relative to this script. */
const migrationsOf = (context) =>
    fileURLToPath(
        new URL(`../packages/api/${context}/src/infrastructure/db/migrations`, import.meta.url),
    );

const connectionString = process.env.LANDED_DATABASE_URL;
if (!connectionString) {
    process.stderr.write('LANDED_DATABASE_URL is not set: set it in the environment or in .env.\n');
    process.exit(1);
}

const pool = new Pool({ connectionString });
try {
    // One connection holds the lock and runs the migrations; another run waits for it here.
    const client = await pool.connect();
    try {
        await client.query('SELECT pg_advisory_lock(hashtext($1))', [MIGRATION_LOCK]);
        try {
            const db = drizzle({ client });
            for (const context of CONTEXTS) {
                if (!existsSync(join(migrationsOf(context), 'meta', '_journal.json'))) continue;
                await migrate(db, {
                    migrationsFolder: migrationsOf(context),
                    migrationsTable: `__drizzle_migrations_${context}`,
                });
                process.stdout.write(`Migrated ${context}.\n`);
            }
        } finally {
            await client.query('SELECT pg_advisory_unlock(hashtext($1))', [MIGRATION_LOCK]);
        }
    } finally {
        client.release();
    }
} finally {
    await pool.end();
}
