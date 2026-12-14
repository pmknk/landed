import type { TestEvidence, TestSpec } from '@landed/contracts';
import {
    customType,
    doublePrecision,
    index,
    integer,
    jsonb,
    pgTable,
    primaryKey,
    text,
    timestamp,
    uuid,
} from 'drizzle-orm/pg-core';

// The testing context's tables only. No foreign key to other contexts' tables: a test's
// workspace, ticket and worker are trusted as given. Every instant is stored with its time zone
// and to the millisecond.

const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
/** Bytes, as Postgres's `bytea`. */
const bytes = customType<{ data: Uint8Array; driverData: Buffer }>({
    dataType: () => 'bytea',
    toDriver: (value) => Buffer.from(value),
    fromDriver: (value) => new Uint8Array(value),
});

/** A workspace's Landed tests: active ones, tickets' drafts and rejected drafts. */
export const tests = pgTable(
    'tests',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        /** The front matter's `id`, e.g. ADM-LOGIN-003. */
        key: text('key').notNull(),
        /** What the front matter says, as read when it was saved. */
        spec: jsonb('spec').$type<TestSpec>().notNull(),
        markdown: text('markdown').notNull(),
        body: text('body').notNull(),
        /** `active`, `draft` or `rejected`. */
        status: text('status').notNull(),
        ticketId: uuid('ticket_id'),
        ticketKey: text('ticket_key'),
        version: integer('version').notNull(),
        /** The cached Playwright script an agent wrote; null for none. */
        script: text('script'),
        scriptUpdatedAt: instant('script_updated_at'),
        createdBy: uuid('created_by'),
        createdAt: instant('created_at').notNull(),
        updatedAt: instant('updated_at').notNull(),
    },
    (table) => [
        index('tests_workspace_id_key_idx').on(table.workspaceId, table.key),
        index('tests_ticket_id_idx').on(table.ticketId),
    ],
);

/** Every saved version of a Landed test's text. */
export const testVersions = pgTable(
    'test_versions',
    {
        testId: uuid('test_id').notNull(),
        version: integer('version').notNull(),
        markdown: text('markdown').notNull(),
        byName: text('by_name'),
        note: text('note').notNull(),
        createdAt: instant('created_at').notNull(),
    },
    (table) => [primaryKey({ columns: [table.testId, table.version] })],
);

/** Changes agents proposed to active tests during tickets. */
export const testRevisions = pgTable(
    'test_revisions',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        testId: uuid('test_id').notNull(),
        ticketId: uuid('ticket_id').notNull(),
        ticketKey: text('ticket_key').notNull(),
        markdown: text('markdown').notNull(),
        baseMarkdown: text('base_markdown').notNull(),
        baseVersion: integer('base_version').notNull(),
        authorName: text('author_name'),
        /** `pending`, `accepted` or `rejected`. */
        state: text('state').notNull(),
        createdAt: instant('created_at').notNull(),
    },
    (table) => [index('test_revisions_workspace_id_state_idx').on(table.workspaceId, table.state)],
);

/** Tests' results, one per test and environment of a run. */
export const testResults = pgTable(
    'test_results',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        testKey: text('test_key').notNull(),
        testId: uuid('test_id'),
        title: text('title').notNull(),
        /** `landed` or `machine`. */
        source: text('source').notNull(),
        environment: text('environment').notNull(),
        status: text('status').notNull(),
        mode: text('mode').notNull(),
        reason: text('reason').notNull(),
        evidence: jsonb('evidence').$type<TestEvidence[]>().notNull(),
        verdict: text('verdict'),
        durationMs: integer('duration_ms'),
        costUsd: doublePrecision('cost_usd'),
        workerId: uuid('worker_id'),
        ticketId: uuid('ticket_id'),
        ticketKey: text('ticket_key'),
        stepTitle: text('step_title'),
        jobId: uuid('job_id'),
        createdAt: instant('created_at').notNull(),
    },
    (table) => [
        index('test_results_workspace_id_created_at_idx').on(table.workspaceId, table.createdAt),
        index('test_results_ticket_id_idx').on(table.ticketId),
    ],
);

/** Screenshots of results' evidence. */
export const testImages = pgTable('test_images', {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    mime: text('mime').notNull(),
    data: bytes('data').notNull(),
    createdAt: instant('created_at').notNull(),
});

/** Tests on workers' machines (`~/.landed/tests`), as each worker last reported them. */
export const machineTests = pgTable(
    'machine_tests',
    {
        id: uuid('id').primaryKey(),
        workspaceId: uuid('workspace_id').notNull(),
        workerId: uuid('worker_id').notNull(),
        /** Under `~/.landed/tests`, e.g. `auth/login/ADM-LOGIN-001.md`. */
        path: text('path').notNull(),
        key: text('key').notNull(),
        spec: jsonb('spec').$type<TestSpec>().notNull(),
        markdown: text('markdown').notNull(),
        body: text('body').notNull(),
        script: text('script'),
        scannedAt: instant('scanned_at').notNull(),
    },
    (table) => [index('machine_tests_workspace_id_idx').on(table.workspaceId, table.workerId)],
);

/** When each worker last reported its machine tests. */
export const machineTestScans = pgTable(
    'machine_test_scans',
    {
        workspaceId: uuid('workspace_id').notNull(),
        workerId: uuid('worker_id').notNull(),
        scannedAt: instant('scanned_at').notNull(),
    },
    (table) => [primaryKey({ columns: [table.workspaceId, table.workerId] })],
);
