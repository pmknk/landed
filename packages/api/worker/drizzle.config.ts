import { defineConfig } from 'drizzle-kit';

// Generates the worker context's migrations from its schema:
// cd packages/api/worker && npx drizzle-kit generate --name <name>
export default defineConfig({
    dialect: 'postgresql',
    schema: './src/infrastructure/db/schema.ts',
    out: './src/infrastructure/db/migrations',
    migrations: { table: '__drizzle_migrations_worker' },
});
