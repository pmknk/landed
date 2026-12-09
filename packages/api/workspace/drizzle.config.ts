import { defineConfig } from 'drizzle-kit';

// Generates the workspace context's migrations from its schema:
// cd packages/api/workspace && npx drizzle-kit generate --name <name>
export default defineConfig({
    dialect: 'postgresql',
    schema: './src/infrastructure/db/schema.ts',
    out: './src/infrastructure/db/migrations',
    migrations: { table: '__drizzle_migrations_workspace' },
});
