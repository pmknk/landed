import { PipelineGraph, TicketLibrary, TicketRunState, type TicketStatus } from '@landed/contracts';
import { and, desc, eq, max } from 'drizzle-orm';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import { Ticket } from '../../domain/ticket/ticket.aggregate';
import type { RunDatabase } from './database';
import { tickets } from './schema';

type TicketRow = typeof tickets.$inferSelect;

function toDomain(row: TicketRow): Ticket {
    return Ticket.restore({
        id: row.id,
        workspaceId: row.workspaceId,
        projectId: row.projectId,
        projectKey: row.projectKey,
        number: row.number,
        title: row.title,
        description: row.description,
        createdBy: row.createdBy,
        createdByName: row.createdByName,
        workerId: row.workerId,
        folder: row.folder,
        mainBranch: row.mainBranch,
        pipelineVersion: row.pipelineVersion,
        // Written only from checked values; parsed again so a hand-edited row fails loudly.
        graph: PipelineGraph.parse(row.graph),
        library: TicketLibrary.parse(row.library),
        run: TicketRunState.parse(row.run),
        version: row.version,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        finishedAt: row.finishedAt,
    });
}

/** Stores tickets in Postgres, one statement per call. */
export class DrizzleTicketRepository implements TicketRepository {
    constructor(private readonly db: RunDatabase) {}

    async add(ticket: Ticket): Promise<void> {
        await this.db.insert(tickets).values({
            id: ticket.id,
            workspaceId: ticket.workspaceId,
            projectId: ticket.projectId,
            projectKey: ticket.projectKey,
            number: ticket.number,
            title: ticket.title,
            description: ticket.description,
            createdBy: ticket.createdBy,
            createdByName: ticket.createdByName,
            workerId: ticket.workerId,
            folder: ticket.folder,
            mainBranch: ticket.mainBranch,
            pipelineVersion: ticket.pipelineVersion,
            graph: ticket.graph,
            library: ticket.library,
            run: ticket.run,
            status: ticket.run.status,
            version: ticket.version,
            createdAt: ticket.createdAt,
            updatedAt: ticket.updatedAt,
            finishedAt: ticket.finishedAt,
        });
    }

    async save(ticket: Ticket): Promise<void> {
        await this.db
            .update(tickets)
            .set({
                run: ticket.run,
                status: ticket.run.status,
                version: ticket.version,
                updatedAt: ticket.updatedAt,
                finishedAt: ticket.finishedAt,
            })
            .where(eq(tickets.id, ticket.id));
    }

    async get(workspaceId: string, ticketId: string): Promise<Ticket | null> {
        const [row] = await this.db
            .select()
            .from(tickets)
            .where(and(eq(tickets.workspaceId, workspaceId), eq(tickets.id, ticketId)));
        return row === undefined ? null : toDomain(row);
    }

    async getByNumber(
        workspaceId: string,
        projectId: string,
        number: number,
    ): Promise<Ticket | null> {
        const [row] = await this.db
            .select()
            .from(tickets)
            .where(
                and(
                    eq(tickets.workspaceId, workspaceId),
                    eq(tickets.projectId, projectId),
                    eq(tickets.number, number),
                ),
            );
        return row === undefined ? null : toDomain(row);
    }

    async listByProject(
        workspaceId: string,
        projectId: string,
        status: TicketStatus | undefined,
    ): Promise<Ticket[]> {
        const rows = await this.db
            .select()
            .from(tickets)
            .where(
                and(
                    eq(tickets.workspaceId, workspaceId),
                    eq(tickets.projectId, projectId),
                    status === undefined ? undefined : eq(tickets.status, status),
                ),
            )
            .orderBy(desc(tickets.number));
        return rows.map(toDomain);
    }

    async nextNumber(projectId: string): Promise<number> {
        const [row] = await this.db
            .select({ highest: max(tickets.number) })
            .from(tickets)
            .where(eq(tickets.projectId, projectId));
        return (row?.highest ?? 0) + 1;
    }
}
