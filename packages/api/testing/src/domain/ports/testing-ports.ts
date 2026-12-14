import type { AgentJobTests, Role, TestEnvironmentEntry, TestsAccess } from '@landed/contracts';

// What the testing context reads of other contexts, each answered by an adapter in the API.

/** The workspace context: who is a member, with which role. */
export interface TestingWorkspaces {
    roleOf(userId: string, workspaceId: string): Promise<Role | null>;
}

/** The identity context: people's names. */
export interface TestingPeople {
    nameOf(userId: string): Promise<string | null>;
}

/** A ticket as tests see it. */
export interface TestTicket {
    readonly id: string;
    readonly key: string;
    readonly title: string;
    readonly projectId: string;
    /** Whether it finished (done): its drafts become active. */
    readonly done: boolean;
}

/** The run context: tickets. */
export interface TestTickets {
    get(workspaceId: string, ticketId: string): Promise<TestTicket | null>;
    many(workspaceId: string, ticketIds: readonly string[]): Promise<TestTicket[]>;
}

/** The worker context: the workspace's workers. */
export interface TestWorkers {
    list(workspaceId: string): Promise<{ id: string; name: string; online: boolean }[]>;
}

/** A running job that calls test tools, as the run context knows it. */
export interface TestJob {
    readonly id: string;
    readonly workspaceId: string;
    readonly workerId: string;
    /** `agent` (a step or a test run), `chat` (a chat with an agent) or `askAi`. */
    readonly kind: 'agent' | 'chat' | 'askAi';
    readonly access: TestsAccess;
    readonly tests: AgentJobTests | null;
    /** Its ticket; null for a test run or Ask AI. */
    readonly ticket: TestTicket | null;
    /** The project it works in, when known. */
    readonly projectId: string | null;
    readonly stepTitle: string | null;
    readonly agentName: string | null;
    /** The person it works for. */
    readonly userId: string | null;
}

/** The run context: the calling worker's running job, or null. */
export interface TestJobs {
    runningJobOf(
        worker: { workerId: string; workspaceId: string },
        jobId: string,
    ): Promise<TestJob | null>;
}

/** The library context: the workspace's test environments, wherever their skills live. */
export interface TestEnvironments {
    list(workspaceId: string): Promise<TestEnvironmentEntry[]>;
}
