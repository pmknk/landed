import type { TicketPriority, TicketStatus } from '@landed/contracts';
import type { Ticket } from '../ticket/ticket.aggregate';

/** Which of a project's tickets a list keeps; every one when a field is absent. */
export interface TicketFilter {
    readonly status?: TicketStatus | undefined;
    readonly priority?: TicketPriority | undefined;
    /** Of this type, without regard to case. */
    readonly type?: string | undefined;
    /** With this label, without regard to case. */
    readonly label?: string | undefined;
}

/** A ticket whose Wait block's time came. */
export interface DueTicket {
    readonly id: string;
    readonly workspaceId: string;
}

/** How many sub-tickets a ticket has, and how many of them are done. */
export interface SubTicketCount {
    readonly count: number;
    readonly done: number;
}

/** Stores tickets. */
export interface TicketRepository {
    /** Stores a new ticket. */
    add(ticket: Ticket): Promise<void>;

    /** Writes what the ticket may change: its fields, what it runs with, its run and times. */
    save(ticket: Ticket): Promise<void>;

    /** Removes a ticket (a draft); its sub-tickets stay, without a parent. */
    delete(ticket: Ticket): Promise<void>;

    /** The ticket's sub-tickets, by number. */
    listSubTickets(workspaceId: string, parentTicketId: string): Promise<Ticket[]>;

    /** The project's tickets that have sub-tickets, by id, with their counts. */
    subTicketCounts(workspaceId: string, projectId: string): Promise<Map<string, SubTicketCount>>;

    /** The workspace's ticket with this id; null when it has none. */
    get(workspaceId: string, ticketId: string): Promise<Ticket | null>;

    /** Whether a ticket of the project is running, waiting or stuck on the pipeline. */
    isPipelineRunning(workspaceId: string, projectId: string, pipelineId: string): Promise<boolean>;

    /** The project's ticket with this number; null when it has none. */
    getByNumber(workspaceId: string, projectId: string, number: number): Promise<Ticket | null>;

    /** The project's tickets, newest first; only those the filter keeps. */
    listByProject(workspaceId: string, projectId: string, filter: TicketFilter): Promise<Ticket[]>;

    /**
     * The workspace's tasks that are not over or finished after `finishedSince`, newest first,
     * at most `limit`.
     */
    listTasks(workspaceId: string, finishedSince: Date, limit: number): Promise<Ticket[]>;

    /**
     * The workspace's tickets pinned to the worker that are not drafts or child runs, the most
     * recently changed first, at most `limit`.
     */
    listByWorker(workspaceId: string, workerId: string, limit: number): Promise<Ticket[]>;

    /** The tickets with these ids, of any workspace. */
    listByIds(ticketIds: readonly string[]): Promise<Ticket[]>;

    /** The tickets waiting at a Wait block whose time came by `now`, the earliest first. */
    listDue(now: Date, limit: number): Promise<DueTicket[]>;

    /** The waiting tickets whose Wait block waits on a call to the webhook with this token. */
    listWaitingOnHook(token: string): Promise<Ticket[]>;

    /** The number the project's next ticket gets: 1 more than its highest, 1 for its first. */
    nextNumber(projectId: string): Promise<number>;
}
