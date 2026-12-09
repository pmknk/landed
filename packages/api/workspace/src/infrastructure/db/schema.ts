import { Role } from '@landed/contracts';
import { integer, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// The workspace context's tables only. No foreign key to identity's users: a context never
// reads another's tables, so a membership's user is trusted as given.

/** An instant with its time zone, to the millisecond. */
const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

export const membershipRole = pgEnum('membership_role', Role.enum);

export const workspaces = pgTable('workspaces', {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    /** Optimistic concurrency: each save checks the version it loaded and stores the next. */
    version: integer('version').notNull(),
});

export const memberships = pgTable(
    'memberships',
    {
        workspaceId: uuid('workspace_id')
            .notNull()
            .references(() => workspaces.id, { onDelete: 'cascade' }),
        userId: uuid('user_id').notNull(),
        role: membershipRole('role').notNull(),
        /** When the membership began; kept across saves (the repository upserts). */
        joinedAt: instant('joined_at').notNull().defaultNow(),
    },
    // A user is a member of a workspace once.
    (table) => [primaryKey({ columns: [table.workspaceId, table.userId] })],
);
